import { z } from "zod";
import { NotConnected } from "./connect";
import { isPlankaId, Problem } from "./planka";

/** Answers with what `work` returns (a file is an answer already), or with a sentence the person can act on. */
export async function answer(work: () => Promise<unknown>): Promise<Response> {
	try {
		const result = await work();
		return result instanceof Response ? result : Response.json(result, { headers: { "Cache-Control": "no-store" } });
	} catch (error) {
		if (!(error instanceof Problem)) throw error;
		// Never 401: the browser takes that for its own session and signs the person out of Mailflare.
		return Response.json({ error: error.message, ...(error instanceof NotConnected ? { state: error.state } : {}) }, { status: error.status === 401 ? 409 : error.status });
	}
}

export async function readBody<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
	const parsed = schema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) throw new Problem("Something in the form is missing or not valid", 400);
	return parsed.data;
}

export const plankaId = z.string().refine(isPlankaId);
