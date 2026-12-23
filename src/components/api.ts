import { authFetch } from "@mailflare/plugin-sdk/host/lib/auth/client";
import type { PersonState } from "../types";

/** What the server answered instead of the data. `state` is set when the person's own connection stands in the way. */
export class ApiError extends Error {
	constructor(message: string, readonly state: PersonState | null) {
		super(message);
	}
}

export async function api<T>(path: string, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" = "GET", body?: unknown): Promise<T> {
	const response = await authFetch(`/api/plugins/app-planka/${path}`, { method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
	const data = (await response.json().catch(() => null)) as (T & { error?: string; state?: PersonState }) | null;
	if (!response.ok || !data) throw new ApiError(data?.error ?? `Mailflare did not answer as expected (${response.status})`, data?.state ?? null);
	return data;
}

/** Another request is making this person's key: worth asking again. Anything else is not. */
export const retryWhileConnecting = {
	retry: (count: number, error: Error) => count < 5 && error instanceof ApiError && (error.state === "connecting" || error.state === "available"),
	retryDelay: 1000,
};
