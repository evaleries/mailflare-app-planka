import { and, eq, inArray, lt } from "drizzle-orm";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { pluginRecords } from "@mailflare/plugin-sdk/host/db/schema";
import { selectInBatches } from "@mailflare/plugin-sdk/host/lib/db-params";
import type { CardDraft, CardLink, Connection, Person } from "./types";

/*
 * This app's records in Mailflare's plugin storage. Assistant tools and account events receive the environment and no
 * `ctx.storage`, so every caller goes through here; the rows have the same shape as the ones `ctx.storage` writes.
 */
const PLUGIN_ID = "mailflare-app-planka";
/** A connection attempt that never finished (the server stopped half way) may be taken over after this long. */
const CLAIM_MS = 60_000;
const DRAFT_MS = 24 * 60 * 60 * 1000;

type Collection = "connection" | "people" | "links" | "drafts";

const recordId = (collection: Collection, id: string) => `${PLUGIN_ID}/${collection}/${id}`;
const inCollection = (collection: Collection) => and(eq(pluginRecords.pluginId, PLUGIN_ID), eq(pluginRecords.collection, collection));

async function read<T>(env: CloudflareEnv, collection: Collection, id: string): Promise<T | null> {
	const [row] = await getDb(env).select({ data: pluginRecords.data }).from(pluginRecords).where(eq(pluginRecords.id, recordId(collection, id))).limit(1);
	return row ? (JSON.parse(row.data) as T) : null;
}

async function write(env: CloudflareEnv, collection: Collection, id: string, data: unknown, indexKey: string | null = null): Promise<void> {
	const set = { data: JSON.stringify(data), indexKey, sortValue: Date.now(), updatedAt: new Date() };
	await getDb(env).insert(pluginRecords).values({ id: recordId(collection, id), pluginId: PLUGIN_ID, collection, recordId: id, ...set }).onConflictDoUpdate({ target: pluginRecords.id, set });
}

async function remove(env: CloudflareEnv, collection: Collection, id: string): Promise<void> {
	await getDb(env).delete(pluginRecords).where(eq(pluginRecords.id, recordId(collection, id)));
}

export const readConnection = (env: CloudflareEnv) => read<Connection>(env, "connection", "default");
export const saveConnection = (env: CloudflareEnv, connection: Connection) => write(env, "connection", "default", connection);
export const deleteConnection = (env: CloudflareEnv) => remove(env, "connection", "default");

export const readPerson = (env: CloudflareEnv, userId: string) => read<Person>(env, "people", userId);
export const savePerson = (env: CloudflareEnv, userId: string, person: Person) => write(env, "people", userId, person, person.state === "connected" ? person.plankaUserId : null);
export const deletePerson = (env: CloudflareEnv, userId: string) => remove(env, "people", userId);

/** Everybody's keys and proposals. */
export async function clearPeople(env: CloudflareEnv): Promise<void> {
	for (const collection of ["people", "drafts"] as const) await getDb(env).delete(pluginRecords).where(inCollection(collection));
}

export async function listPeople(env: CloudflareEnv): Promise<Map<string, Person>> {
	const rows = await getDb(env).select({ userId: pluginRecords.recordId, data: pluginRecords.data }).from(pluginRecords).where(inCollection("people"));
	return new Map(rows.map((row) => [row.userId, JSON.parse(row.data) as Person]));
}

/** The Mailflare account connected to a Planka account, if any. */
export async function findPersonByAccount(env: CloudflareEnv, plankaUserId: string): Promise<string | null> {
	const [row] = await getDb(env).select({ userId: pluginRecords.recordId }).from(pluginRecords).where(and(inCollection("people"), eq(pluginRecords.indexKey, plankaUserId))).limit(1);
	return row?.userId ?? null;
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

export const saveLink = (env: CloudflareEnv, messageId: string, link: CardLink) => write(env, "links", `${messageId}:${link.cardId}`, link, messageId);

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
	await write(env, "drafts", `${userId}:${id}`, draft, userId);
	return id;
}

export const readDraft = (env: CloudflareEnv, userId: string, id: string) => read<CardDraft>(env, "drafts", `${userId}:${id}`);

/** What only this person owned here: their key and their proposals. Links stay; they hold no name and no key. */
export async function forgetPerson(env: CloudflareEnv, userId: string): Promise<void> {
	await deletePerson(env, userId);
	await getDb(env).delete(pluginRecords).where(and(inCollection("drafts"), eq(pluginRecords.indexKey, userId)));
}
