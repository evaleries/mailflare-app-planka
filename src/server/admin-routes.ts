import { z } from "zod";
import type { PluginRoute } from "@mailflare/plugin-sdk";
import { answer, plankaId, readBody } from "./answers";
import { assignPerson, connectPlanka, disconnectPlanka } from "./connect";
import { storeOf } from "./store";

const connection = z.object({ url: z.string().min(1).max(500), key: z.string().min(1).max(200) });
const choice = z.object({ plankaUserId: plankaId, replace: z.boolean() });

/**
 * What only the primary administrator may change, at /api/plugins/mailflare-app-planka. Mailflare checks who asks and can
 * record the change, which it does not do for the routes in ../routes.ts. In return these get only this app's records,
 * not the environment: index.ts is also loaded where the module that provides it does not exist.
 */
export const adminRoutes: PluginRoute[] = [
	{
		method: "PUT",
		path: "connection",
		permission: "primary",
		handler: ({ request }, ctx) => answer(async () => {
			await connectPlanka(storeOf(ctx), await readBody(request, connection));
			return { ok: true };
		}),
	},
	{ method: "DELETE", path: "connection", permission: "primary", handler: (_, ctx) => answer(async () => ({ keysLeft: await disconnectPlanka(storeOf(ctx)) })) },
	{
		method: "PUT",
		path: "people/:id",
		permission: "primary",
		handler: ({ params, request }, ctx) => answer(async () => {
			await assignPerson(storeOf(ctx), params.id, await readBody(request, choice));
			return { ok: true };
		}),
	},
];
