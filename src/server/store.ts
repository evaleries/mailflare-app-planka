import { and, desc, eq, inArray, lt } from "drizzle-orm";
import type { PluginContext, PluginRecord, PluginStorage } from "@mailflare/plugin-sdk";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { pluginRecords } from "@mailflare/plugin-sdk/host/db/schema";
import { selectInBatches } from "@mailflare/plugin-sdk/host/lib/db-params";
import type { Variables } from "./secrets";
import type { CardDraft, CardLink, Connection, Person } from "./types";

const PLUGIN_ID = "mailflare-app-planka";
/** A connection attempt that never finished (the server stopped half way) may be taken over after this long. */
const CLAIM_MS = 60_000;
const DRAFT_MS = 24 * 60 * 60 * 1000;

/** This app's records, and the variables that encrypt the keys in them. */
export type Store = { records: PluginStorage; variables: Variables };

/** For what Mailflare calls with a `ctx`: the administrator's changes and the setup check. */
export const storeOf = (ctx: PluginContext): Store => ({ records: ctx.storage!, variables: ctx.env ?? {} });

const recordId = (collection: string, id: string) => `${PLUGIN_ID}/${collection}/${id}`;
const inCollection = (collection: string) => and(eq(pluginRecords.pluginId, PLUGIN_ID), eq(pluginRecords.collection, collection));
const toRecord = <T>(row: typeof pluginRecords.$inferSelect): PluginRecord<T> => ({ id: row.recordId, data: JSON.parse(row.data) as T, key: row.indexKey, sort: row.sortValue });

/** For app routes, assistant tools and account events, which get the environment instead: the same rows as `ctx.storage`. */
export function storeIn(env: CloudflareEnv): Store {
	const db = getDb(env);
	const records: PluginStorage = {
		async get<T>(collection: string, id: string) {
			const [row] = await db.select().from(pluginRecords).where(eq(pluginRecords.id, recordId(collection, id))).limit(1);
			return row ? toRecord<T>(row) : null;
		},
		async put(collection, id, data, index) {
			const set = { data: JSON.stringify(data), indexKey: index?.key ?? null, sortValue: index?.sort ?? null, updatedAt: new Date() };
			await db.insert(pluginRecords).values({ id: recordId(collection, id), pluginId: PLUGIN_ID, collection, recordId: id, ...set }).onConflictDoUpdate({ target: pluginRecords.id, set });
		},
		async delete(collection, id) {
			await db.delete(pluginRecords).where(eq(pluginRecords.id, recordId(collection, id)));
		},
		async list<T>(collection: string, options?: { key?: string; limit?: number }) {
			const rows = db.select().from(pluginRecords).where(and(inCollection(collection), options?.key === undefined ? undefined : eq(pluginRecords.indexKey, options.key))).orderBy(desc(pluginRecords.sortValue));
			return (await (options?.limit ? rows.limit(options.limit) : rows)).map((row) => toRecord<T>(row));
		},
	};
	return { records, variables: env as unknown as Variables };
}

export const readConnection = async ({ records }: Store) => (await records.get<Connection>("connection", "default"))?.data ?? null;
export const saveConnection = ({ records }: Store, connection: Connection) => records.put("connection", "default", connection);
export const deleteConnection = ({ records }: Store) => records.delete("connection", "default");

export const readPerson = async ({ records }: Store, userId: string) => (await records.get<Person>("people", userId))?.data ?? null;
/** Found again by Planka account, so that one account never serves two people. */
export const savePerson = ({ records }: Store, userId: string, person: Person) =>
	records.put("people", userId, person, { key: person.state === "connected" || person.state === "assigned" ? person.plankaUserId : null });
export const deletePerson = ({ records }: Store, userId: string) => records.delete("people", userId);

/** People by Mailflare account. `ctx.storage` gives 500 at a time. */
export const listPeople = ({ records }: Store) => records.list<Person>("people");

/** The Mailflare account that has a Planka account, if any. */
export const findPersonByAccount = async ({ records }: Store, plankaUserId: string) => (await records.list("people", { key: plankaUserId, limit: 1 }))[0]?.id ?? null;

/** What only this person owned here: their key and their proposals. Links stay; they hold no name and no key. */
export async function forgetPerson(store: Store, userId: string): Promise<void> {
	await deletePerson(store, userId);
	for (const draft of await store.records.list("drafts", { key: userId })) await store.records.delete("drafts", draft.id);
}

/**
 * Takes the right to connect a person. False when they are connected already or another request is at it: two requests
 * would each make a key, and Planka keeps only the last one, so the key stored here could be the dead one.
 */
export async function claimPerson(env: CloudflareEnv, userId: string): Promise<boolean> {
	const db = getDb(env);
	const id = recordId("people", userId);
	const [row] = await db.select({ data: pluginRecords.data }).from(pluginRecords).where(eq(pluginRecords.id, id)).limit(1);
	const claim = { data: JSON.stringify({ state: "connecting", at: Date.now() } satisfies Person), indexKey: null, updatedAt: new Date() };
	if (!row) return (await db.insert(pluginRecords).values({ id, pluginId: PLUGIN_ID, collection: "people", recordId: userId, ...claim }).onConflictDoNothing().returning({ id: pluginRecords.id })).length > 0;
	const current = JSON.parse(row.data) as Person;
	if (current.state === "connected" || (current.state === "connecting" && Date.now() - current.at < CLAIM_MS)) return false;
	return (await db.update(pluginRecords).set(claim).where(and(eq(pluginRecords.id, id), eq(pluginRecords.data, row.data))).returning({ id: pluginRecords.id })).length > 0;
}

export const saveLink = (env: CloudflareEnv, messageId: string, link: CardLink) => storeIn(env).records.put("links", `${messageId}:${link.cardId}`, link, { key: messageId, sort: Date.now() });

/** The cards made from any of these emails on this Planka server, oldest first. */
export async function listLinks(env: CloudflareEnv, messageIds: string[], url: string): Promise<CardLink[]> {
	const rows = await selectInBatches(messageIds, (batch) =>
		getDb(env).select({ data: pluginRecords.data, createdAt: pluginRecords.sortValue }).from(pluginRecords).where(and(inCollection("links"), inArray(pluginRecords.indexKey, batch))),
	);
	return rows.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0)).map((row) => JSON.parse(row.data) as CardLink).filter((link) => link.url === url);
}

/** Keeps a proposed card for a day. The id carries the person, so nobody else can open it. */
export async function saveDraft(env: CloudflareEnv, userId: string, draft: CardDraft): Promise<string> {
	await getDb(env).delete(pluginRecords).where(and(inCollection("drafts"), eq(pluginRecords.indexKey, userId), lt(pluginRecords.sortValue, Date.now() - DRAFT_MS)));
	const id = crypto.randomUUID();
	await storeIn(env).records.put("drafts", `${userId}:${id}`, draft, { key: userId, sort: Date.now() });
	return id;
}

export const readDraft = async (env: CloudflareEnv, userId: string, id: string) => (await storeIn(env).records.get<CardDraft>("drafts", `${userId}:${id}`))?.data ?? null;
