import { useQuery } from "@tanstack/react-query";
import { authFetch } from "@mailflare/plugin-sdk/host/lib/auth/client";
import type { PersonState } from "../types";

/** What the server answered instead of the data. `state` is set when the person's own connection stands in the way. */
export class ApiError extends Error {
	constructor(message: string, readonly state: PersonState | null, readonly status: number) {
		super(message);
	}
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

async function send<T>(address: string, method: Method, body?: unknown): Promise<T> {
	const response = await authFetch(address, { method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
	const data = (await response.json().catch(() => null)) as (T & { error?: string; state?: PersonState }) | null;
	if (!response.ok || !data) throw new ApiError(data?.error ?? `Mailflare did not answer as expected (${response.status})`, data?.state ?? null, response.status);
	return data;
}

export const api = <T>(path: string, method: Method = "GET", body?: unknown) => send<T>(`/api/planka/${path}`, method, body);
/** For what only the primary administrator may change. */
export const adminApi = <T>(path: string, method: Method, body?: unknown) => send<T>(`/api/plugins/mailflare-app-planka/${path}`, method, body);

/** The cache key of one address, to refresh it after a change. */
export const plankaKey = (path: string) => ["planka", path];

/** Reads one address. `fresh` asks again on every visit and when the person comes back to the tab, as others work in Planka meanwhile. */
export function usePlanka<T>(path: string, { enabled = true, fresh = false }: { enabled?: boolean; fresh?: boolean } = {}) {
	return useQuery({
		queryKey: plankaKey(path),
		queryFn: () => api<T>(path),
		enabled,
		refetchOnMount: fresh ? "always" : false,
		refetchOnWindowFocus: fresh ? "always" : false,
		// An answer is final. Worth another try are a lost connection, and a key that another request is making right now.
		retry: (count, error) => count < 5 && (!(error instanceof ApiError) || error.state === "connecting" || error.state === "available"),
		retryDelay: 1000,
	});
}
