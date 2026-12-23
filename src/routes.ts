import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { users } from "@mailflare/plugin-sdk/host/db/schema";
import { isPrimaryAdmin } from "@mailflare/plugin-sdk/host/lib/auth/admin";
import { getCurrentUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import type { SessionUser } from "@mailflare/plugin-sdk/host/lib/auth/types";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { answer, plankaId, readBody } from "./server/answers";
import { createCard, listBoards, moveCard, readBoard, readCard } from "./server/boards";
import { asPerson, connectPerson, openConnection, personState } from "./server/connect";
import { conversationIds, readEmail } from "./server/email";
import { cardDescription, cardTitle } from "./server/email-utils";
import { isPlankaId, listAccounts, Problem } from "./server/planka";
import { listLinks, listPeople, readConnection, readDraft, readPerson, saveLink, storeIn } from "./server/store";
import type { Account } from "./server/types";
import type { AdminOverview, EmailCards } from "./types";

/** An email can have many cards; the newest are the ones that matter in the reader. */
const MAX_CARDS_ON_EMAIL = 5;

type Input = { env: CloudflareEnv; user: SessionUser; request: Request; params: Record<string, string> };

/** For anyone who is signed in. `getCurrentUser` also refuses a change that another site sends. */
const personRoute = (work: (input: Input) => Promise<unknown>) => async (request: Request, context: { params: Promise<Record<string, string>> }): Promise<Response> => {
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
	return answer(async () => work({ env, user, request, params: await context.params }));
};

const place = z.object({ boardId: plankaId, listId: plankaId });
const newCard = place.extend({
	name: z.string().trim().min(1).max(1024),
	description: z.string().max(20_000),
	dueDate: z.iso.datetime().nullable(),
	messageId: z.string().min(1).max(100).nullable(),
	includeText: z.boolean(),
});

function idParam(value: string): string {
	if (!isPlankaId(value)) throw new Problem("Not found", 404);
	return value;
}

/** Read from what is stored: opening an email never waits for Planka unless it has cards. */
async function emailCards({ env, user, params }: Input): Promise<EmailCards> {
	const store = storeIn(env);
	const connection = await readConnection(store);
	const state = connection ? personState(await readPerson(store, user.id)) : "off";
	if (!connection || state !== "connected") return { state, cards: [] };
	const ids = await conversationIds(env, user, params.id);
	if (!ids) throw new Problem("Not found", 404);
	const links = (await listLinks(env, ids, connection.url)).slice(-MAX_CARDS_ON_EMAIL);
	if (!links.length) return { state, cards: [] };
	const cards = await asPerson(env, user, (access) => Promise.all(links.map((link) => readCard(access, link.cardId))));
	return { state, cards: cards.filter((card) => card !== null) };
}

async function addCard({ env, user, request }: Input): Promise<{ id: string; url: string }> {
	const { messageId, includeText, ...card } = await readBody(request, newCard);
	const email = messageId ? await readEmail(env, user, messageId) : null;
	if (messageId && !email) throw new Problem("This email is not there any more", 404);
	const origin = (env.APP_URL || new URL(request.url).origin).replace(/\/+$/, "");
	const description = email ? cardDescription({ note: card.description, email, link: `${origin}/inbox/${messageId}`, includeText }) : card.description.trim();
	const { url, created } = await asPerson(env, user, async (access) => ({ url: access.url, created: await createCard(access, { ...card, description }) }));
	if (messageId) await saveLink(env, messageId, { cardId: created.id, url });
	return created;
}

/** For the settings screen: the connection, and which Planka account each person has or would get. */
async function adminOverview({ env, user }: Input): Promise<AdminOverview> {
	if (!isPrimaryAdmin(user)) throw new Problem("Only the primary administrator can open this", 403);
	const store = storeIn(env);
	const connection = await readConnection(store);
	if (!connection) return { connection: null, problem: null, accounts: [], people: [] };
	let accounts: Account[] = [];
	let problem: string | null = null;
	try {
		accounts = await listAccounts((await openConnection(store))!);
	} catch (error) {
		if (!(error instanceof Problem)) throw error;
		problem = error.message;
	}
	const known = new Map((await listPeople(store)).map(({ id, data }) => [id, data]));
	const rows = await getDb(env).select({ id: users.id, name: users.name, email: users.email }).from(users).where(and(eq(users.disabled, false), isNull(users.deletedAt))).orderBy(asc(users.email));
	return {
		connection: { url: connection.url, name: connection.name },
		problem,
		accounts: accounts.map(({ id, name, email }) => ({ id, name, email })),
		people: rows.map((row) => {
			const person = known.get(row.id);
			const match = accounts.find((account) => account.email.toLowerCase() === row.email.toLowerCase());
			// Someone Planka did not know before may have an account there by now.
			const state = person && person.state !== "none" ? personState(person) : match ? "available" : "none";
			return { ...row, state, plankaUserId: person && "plankaUserId" in person ? person.plankaUserId : match?.id ?? null };
		}),
	};
}

/** Handlers by the path they answer under /api. What an administrator changes is in server/admin-routes.ts. */
const routes = {
	"planka/admin": { GET: personRoute(adminOverview) },
	"planka/replace-key": { POST: personRoute(async ({ env, user }) => ({ state: await connectPerson(env, user, { replace: true }) })) },
	"planka/boards": { GET: personRoute(({ env, user }) => asPerson(env, user, listBoards)) },
	"planka/boards/[id]": { GET: personRoute(({ env, user, params }) => asPerson(env, user, (access) => readBoard(access, idParam(params.id)))) },
	"planka/cards": { POST: personRoute(addCard) },
	"planka/cards/[id]": {
		PATCH: personRoute(async ({ env, user, params, request }) => {
			const target = await readBody(request, place);
			await asPerson(env, user, (access) => moveCard(access, idParam(params.id), target));
			return { ok: true };
		}),
	},
	"planka/emails/[id]": { GET: personRoute(emailCards) },
	"planka/emails/[id]/title": {
		GET: personRoute(async ({ env, user, params }) => {
			const email = await readEmail(env, user, params.id);
			if (!email) throw new Problem("Not found", 404);
			return { title: cardTitle(email.subject) };
		}),
	},
	"planka/drafts/[id]": {
		GET: personRoute(async ({ env, user, params }) => {
			const draft = await readDraft(env, user.id, params.id);
			if (!draft) throw new Problem("This proposal is gone. Ask the assistant again.", 404);
			return draft;
		}),
	},
};
export default routes;
