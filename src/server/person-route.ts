import { getCurrentUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import type { SessionUser } from "@mailflare/plugin-sdk/host/lib/auth/types";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { answer } from "./answers";

export type Input = { env: CloudflareEnv; user: SessionUser; request: Request; params: Record<string, string> };

/** For anyone who is signed in. `getCurrentUser` also refuses a change that another site sends. */
export const personRoute = (work: (input: Input) => Promise<unknown>) => async (request: Request, context: { params: Promise<Record<string, string>> }): Promise<Response> => {
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
	return answer(async () => work({ env, user, request, params: await context.params }));
};
