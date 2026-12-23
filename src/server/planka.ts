import { publicFetch } from "@mailflare/plugin-sdk/host/lib/security/public-fetch";
import { isPublicHttpsUrl } from "@mailflare/plugin-sdk/host/lib/security/public-url";
import type { Account } from "./types";

const TIMEOUT_MS = 15_000;
const UPLOAD_TIMEOUT_MS = 10 * 60_000;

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

type Target = { url: string; key: string };

/** One request with one person's key. Redirects are not followed, so the key only ever reaches this address. */
async function ask({ url, key }: Target, path: string, init: RequestInit): Promise<Response> {
	const headers = new Headers(init.headers);
	headers.set("X-Api-Key", key);
	try {
		return await publicFetch(`${url}${path}`, { ...init, headers, redirect: "manual" });
	} catch {
		throw new Problem("Planka could not be reached. Try again in a moment.", 502);
	}
}

/** The answer's JSON, or why there is none in words for the person. */
async function readAnswer<T>(response: Response): Promise<T> {
	const data = (await response.json().catch(() => null)) as (T & { message?: string }) | null;
	if (response.ok && data) return data;
	if (response.status === 401) throw new Problem("Planka did not accept the key", 401);
	if (response.status === 403) throw new Problem("Your Planka account may not do that", 403);
	if (response.status === 404) throw new Problem("Not found in Planka, or not shared with you", 404);
	if (response.status === 413) throw new Problem("This file is too large for your Planka server", 413);
	// These two say what is in the way, for example that the storage is full.
	if ((response.status === 409 || response.status === 422) && data?.message) throw new Problem(`Planka: ${data.message}`, response.status);
	throw new Problem(`Planka did not answer as expected (${response.status})`, 502);
}

/** One call to Planka's API. */
export async function plankaRequest<T>(access: Target, method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> {
	return readAnswer(await ask(access, `/api${path}`, {
		method,
		headers: { Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
		body: body === undefined ? undefined : JSON.stringify(body),
		signal: AbortSignal.timeout(TIMEOUT_MS),
	}));
}

/** Passes an uploaded form on as it comes in, so a large file is never held in memory here. */
export async function plankaUpload<T>(access: Target, path: string, request: Request): Promise<T> {
	// Planka refuses a file whose length it is not told. Workers derive it from the kind of stream, other runtimes take the header.
	const length = Number(request.headers.get("Content-Length"));
	if (!request.body || !length) throw new Problem("Choose a file", 400);
	const init: RequestInit & { duplex: "half" } = {
		method: "POST",
		headers: { Accept: "application/json", "Content-Type": request.headers.get("Content-Type") ?? "", "Content-Length": String(length) },
		body: typeof FixedLengthStream === "undefined" ? request.body : request.body.pipeThrough(new FixedLengthStream(length)),
		duplex: "half",
		signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
	};
	return readAnswer(await ask(access, `/api${path}`, init));
}

/** Opens a file. The time limit ends when it starts to arrive, as a large one takes its time. */
export async function plankaDownload(access: Target, path: string): Promise<Response> {
	const abort = new AbortController();
	const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
	try {
		const response = await ask(access, path, { signal: abort.signal });
		return response.ok ? response : await readAnswer(response);
	} finally {
		clearTimeout(timer);
	}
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
