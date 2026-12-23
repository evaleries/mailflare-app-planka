import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { PluginRoute, PluginRouteRequest, PluginUser } from "@mailflare/plugin-sdk";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { users } from "@mailflare/plugin-sdk/host/db/schema";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import type { AdminOverview, EmailCards, PersonState } from "../types";
import { createCard, listBoards, moveCard, readBoard, readCard } from "./boards";
import { asPerson, connectPerson, connectPlanka, disconnectPlanka, linkPerson, NotConnected, openConnection } from "./connect";
import { conversationIds, readEmail } from "./email";
import { cardDescription, cardTitle } from "./email-utils";
import { isPlankaId, listAccounts, Problem } from "./planka";
import { listLinks, listPeople, readConnection, readDraft, readPerson, saveLink } from "./store";
import type { Account } from "./types";

/** An email can have many cards; the newest are the ones that matter in the reader. */
const MAX_CARDS_ON_EMAIL = 5;

type Input = Omit<PluginRouteRequest, "user"> & { user: PluginUser; env: CloudflareEnv };

/** Answers with what `work` returns, or with a sentence the person can act on. */
const answer = (work: (input: Input) => Promise<unknown>): PluginRoute["handler"] => async (input) => {
	try {
		return Response.json(await work({ ...input, user: input.user!, env: getEnv() }), { headers: { "Cache-Control": "no-store" } });
	} catch (error) {
		if (!(error instanceof Problem)) throw error;
		// Never 401: the browser takes that for its own session and signs the person out of Mailflare.
		return Response.json({ error: error.message, ...(error instanceof NotConnected ? { state: error.state } : {}) }, { status: error.status === 401 ? 409 : error.status });
	}
};

async function readBody<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
	const parsed = schema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) throw new Problem("Something in the form is missing or not valid", 400);
	return parsed.data;
}

const plankaId = z.string().refine(isPlankaId);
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
	const connection = await readConnection(env);
	const state: PersonState = connection ? (await readPerson(env, user.id))?.state ?? "available" : "off";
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

/** The connection, and which Planka account each person has or would get. */
async function adminOverview(env: CloudflareEnv): Promise<AdminOverview> {
	const connection = await readConnection(env);
	if (!connection) return { connection: null, problem: null, accounts: [], people: [] };
	let accounts: Account[] = [];
	let problem: string | null = null;
	try {
		accounts = await listAccounts((await openConnection(env))!);
	} catch (error) {
		if (!(error instanceof Problem)) throw error;
		problem = error.message;
	}
	const known = await listPeople(env);
	const rows = await getDb(env).select({ id: users.id, name: users.name, email: users.email }).from(users).where(and(eq(users.disabled, false), isNull(users.deletedAt))).orderBy(asc(users.email));
	return {
		connection: { url: connection.url, name: connection.name },
		problem,
		accounts: accounts.map(({ id, name, email }) => ({ id, name, email })),
		people: rows.map((row) => {
			const person = known.get(row.id);
			const match = accounts.find((account) => account.email.toLowerCase() === row.email.toLowerCase());
			// Someone Planka did not know before may have an account there by now.
			const current = person?.state === "none" || !person ? (match ? "available" : "none") : person.state;
			return { ...row, state: current, plankaUserId: person && "plankaUserId" in person ? person.plankaUserId : match?.id ?? null };
		}),
	};
}

export const routes: PluginRoute[] = [
	{ method: "POST", path: "replace-key", handler: answer(async ({ env, user }) => ({ state: await connectPerson(env, user, { replace: true }) })) },
	{ method: "GET", path: "boards", handler: answer(({ env, user }) => asPerson(env, user, listBoards)) },
	{ method: "GET", path: "boards/:id", handler: answer(({ env, user, params }) => asPerson(env, user, (access) => readBoard(access, idParam(params.id)))) },
	{ method: "POST", path: "cards", handler: answer(addCard) },
	{
		method: "PATCH",
		path: "cards/:id",
		handler: answer(async ({ env, user, params, request }) => {
			const target = await readBody(request, place);
			await asPerson(env, user, (access) => moveCard(access, idParam(params.id), target));
			return { ok: true };
		}),
	},
	{ method: "GET", path: "emails/:id", handler: answer(emailCards) },
	{
		method: "GET",
		path: "emails/:id/title",
		handler: answer(async ({ env, user, params }) => {
			const email = await readEmail(env, user, params.id);
			if (!email) throw new Problem("Not found", 404);
			return { title: cardTitle(email.subject) };
		}),
	},
	{
		method: "GET",
		path: "drafts/:id",
		handler: answer(async ({ env, user, params }) => {
			const draft = await readDraft(env, user.id, params.id);
			if (!draft) throw new Problem("This proposal is gone. Ask the assistant again.", 404);
			return draft;
		}),
	},
	{ method: "GET", path: "admin", permission: "primary", handler: answer(({ env }) => adminOverview(env)) },
	{
		method: "PUT",
		path: "admin/connection",
		permission: "primary",
		handler: answer(async ({ env, request }) => {
			await connectPlanka(env, await readBody(request, z.object({ url: z.string().min(1).max(500), key: z.string().min(1).max(200) })));
			return adminOverview(env);
		}),
	},
	{ method: "DELETE", path: "admin/connection", permission: "primary", handler: answer(async ({ env }) => ({ keysLeft: await disconnectPlanka(env) })) },
	{
		method: "PUT",
		path: "admin/people/:id",
		permission: "primary",
		handler: answer(async ({ env, params, request }) => {
			const choice = await readBody(request, z.object({ plankaUserId: plankaId, replace: z.boolean() }));
			const [user] = await getDb(env).select({ id: users.id, email: users.email }).from(users).where(and(eq(users.id, params.id), isNull(users.deletedAt))).limit(1);
			if (!user) throw new Problem("This account is not there any more", 404);
			await linkPerson(env, user, choice);
			return adminOverview(env);
		}),
	},
];
