import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { authFetch } from "@mailflare/plugin-sdk/host/lib/auth/client";
import type { PersonState } from "../types";

/** Others work in Planka meanwhile, and it cannot tell this browser about it. */
const LIVE_MS = 30_000;

/** What the server answered instead of the data. `state` is set when the person's own connection stands in the way. */
export class ApiError extends Error {
	constructor(message: string, readonly state: PersonState | null, readonly status: number) {
		super(message);
	}
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

async function send<T>(address: string, method: Method, body?: unknown): Promise<T> {
	const json = body === undefined || body instanceof FormData ? {} : { headers: { "Content-Type": "application/json" } };
	const response = await authFetch(address, { method, ...json, body: body === undefined || body instanceof FormData ? body : JSON.stringify(body) });
	const data = (await response.json().catch(() => null)) as (T & { error?: string; state?: PersonState }) | null;
	if (!response.ok || !data) throw new ApiError(data?.error ?? `Mailflare did not answer as expected (${response.status})`, data?.state ?? null, response.status);
	return data;
}

export const api = <T>(path: string, method: Method = "GET", body?: unknown) => send<T>(`/api/planka/${path}`, method, body);
/** For what only the primary administrator may change. */
export const adminApi = <T>(path: string, method: Method, body?: unknown) => send<T>(`/api/plugins/mailflare-app-planka/${path}`, method, body);

/** The cache key of one address, to refresh it after a change. */
export const plankaKey = (path: string) => ["planka", path];

// An answer is final. Worth another try are a lost connection, and a key that another request is making right now.
const retry = (count: number, error: Error) => count < 5 && (!(error instanceof ApiError) || error.state === "connecting" || error.state === "available");

type ReadOptions = {
	enabled?: boolean;
	/** Asks again on every visit and when the person comes back to the tab. */
	fresh?: boolean;
	/** Also asks again while it is on the screen. */
	live?: boolean;
};

const reading = ({ enabled = true, fresh = false, live = false }: ReadOptions) => ({
	enabled,
	refetchOnMount: fresh || live ? "always" as const : false,
	refetchOnWindowFocus: fresh || live ? "always" as const : false,
	refetchInterval: live ? LIVE_MS : false as const,
	retry,
	retryDelay: 1000,
});

/** Reads one address. */
export function usePlanka<T>(path: string, options: ReadOptions = {}) {
	return useQuery({ queryKey: plankaKey(path), queryFn: () => api<T>(path), ...reading(options) });
}

/** Reads a long list part by part, newest first. */
export function usePlankaList<T extends { next: string | null }>(path: string, options: ReadOptions = {}) {
	return useInfiniteQuery({
		queryKey: plankaKey(path),
		queryFn: ({ pageParam }) => api<T>(pageParam ? `${path}${path.includes("?") ? "&" : "?"}before=${encodeURIComponent(pageParam)}` : path),
		initialPageParam: null as string | null,
		getNextPageParam: (last) => last.next,
		...reading(options),
	});
}

/** One request, how what is on the screen looks after it, and what follows once Planka has done it. */
export type Change<T> = { path: string; method: Exclude<Method, "GET">; body?: unknown; preview?: (current: T) => T; onDone?: (id: string) => void };

/**
 * Changes something that `path` shows. The preview is visible at once, the requests go out one after the other, and then everything
 * that may show it is read again. When Planka refuses, the screen goes back and says why.
 */
export function useChanges<T>(path: string) {
	const queryClient = useQueryClient();
	const queryKey = plankaKey(path);
	const mutationKey = ["planka-change", path];
	return useMutation({
		mutationKey,
		scope: { id: mutationKey.join(":") },
		mutationFn: ({ path: address, method, body }: Change<T>) => api<{ id: string }>(address, method, body),
		onMutate: async ({ preview }) => {
			if (!preview) return undefined;
			await queryClient.cancelQueries({ queryKey });
			const before = queryClient.getQueryData<T>(queryKey);
			if (before) queryClient.setQueryData<T>(queryKey, preview(before));
			return before;
		},
		// Not left to the caller of `mutate`: that would be forgotten when its window closes before the answer.
		onSuccess: ({ id }, { onDone }) => onDone?.(id),
		onError: (error, _change, before) => {
			if (before) queryClient.setQueryData(queryKey, before);
			toast.error(error.message);
		},
		onSettled: () => {
			// While more changes wait, what Planka has by now would undo them on the screen.
			if (queryClient.isMutating({ mutationKey }) === 1) void refreshCards(queryClient, path);
		},
	});
}

/** Reads again what was changed, and the boards, lists and emails that may show the same card. */
export const refreshCards = (queryClient: ReturnType<typeof useQueryClient>, path?: string) =>
	queryClient.invalidateQueries({ predicate: ({ queryKey: [app, address] }) => app === "planka" && typeof address === "string" && (address === path || /^(boards|lists|emails)\//.test(address)) });
