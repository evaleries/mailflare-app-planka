import { publicFetch } from "@mailflare/plugin-sdk/host/lib/security/public-fetch";
import { isPublicHttpsUrl } from "@mailflare/plugin-sdk/host/lib/security/public-url";
import type { Account } from "./types";

const TIMEOUT_MS = 15_000;

/** Something the person can read and act on. `status` is Planka's own, or the one to answer with. */
export class Problem extends Error {
	constructor(message: string, readonly status: number) {
		super(message);
	}
}

/** The key everything here depends on is gone; only the primary administrator can repair that. */
export const adminKeyGone = () => new Problem("Planka no longer accepts the administrator's key. An administrator has to connect Planka again under Admin → Updates → Planka → Settings.", 409);

export const isPlankaId = (value: unknown): value is string => typeof value === "string" && /^[1-9]\d{0,18}$/.test(value);

/** The address to store: https, a public host, no slash at the end. Null when it is not usable. */
export function plankaAddress(value: string): string | null {
	const text = value.trim();
	if (!isPublicHttpsUrl(text)) return null;
	const url = new URL(text);
	return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
}

/** One call to Planka's API with one person's key. Redirects are not followed, so the key only ever reaches this address. */
export async function plankaRequest<T>({ url, key }: { url: string; key: string }, method: "GET" | "POST" | "PATCH", path: string, body?: unknown): Promise<T> {
	let response: Response;
	try {
		response = await publicFetch(`${url}/api${path}`, {
			method,
			headers: { "X-Api-Key": key, Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
			body: body === undefined ? undefined : JSON.stringify(body),
			redirect: "manual",
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
	} catch {
		throw new Problem("Planka could not be reached. Try again in a moment.", 502);
	}
	const data = (await response.json().catch(() => null)) as T | null;
	if (response.ok && data) return data;
	if (response.status === 401) throw new Problem("Planka did not accept the key", 401);
	if (response.status === 403) throw new Problem("Your Planka account may not do that", 403);
	if (response.status === 404) throw new Problem("Not found in Planka, or not shared with you", 404);
	throw new Problem(`Planka did not answer as expected (${response.status})`, 502);
}

type PlankaUser = { id: string; name: string; email: string; username: string | null; role: string; isDeactivated: boolean; apiKeyPrefix: string | null };

const toAccount = (user: PlankaUser): Account => ({ id: user.id, name: user.name, email: user.email, username: user.username, isAdmin: user.role === "admin", keyPrefix: user.apiKeyPrefix ?? null });

/** Whose key this is. */
export async function readOwner(access: { url: string; key: string }): Promise<Account> {
	return toAccount((await plankaRequest<{ item: PlankaUser }>(access, "GET", "/users/me")).item);
}

/** Every active Planka account, with the administrator's key. */
export async function listAccounts(admin: { url: string; key: string }): Promise<Account[]> {
	try {
		return (await plankaRequest<{ items: PlankaUser[] }>(admin, "GET", "/users")).items.filter((user) => !user.isDeactivated).map(toAccount);
	} catch (error) {
		if (!(error instanceof Problem) || (error.status !== 401 && error.status !== 403)) throw error;
		throw adminKeyGone();
	}
}

/** Makes an API key for an account. Planka keeps one per account: an earlier one stops working. */
export async function createKey(access: { url: string; key: string }, accountId: string): Promise<string> {
	return (await plankaRequest<{ included: { apiKey: string } }>(access, "POST", `/users/${accountId}/api-key`)).included.apiKey;
}

export async function removeKey(access: { url: string; key: string }, accountId: string): Promise<void> {
	await plankaRequest(access, "PATCH", `/users/${accountId}`, { apiKey: null });
}

/** The part of a key Planka shows to administrators. */
export const keyPrefix = (key: string): string => key.split("_")[0];
