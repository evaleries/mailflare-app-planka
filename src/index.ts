import { definePlugin } from "@mailflare/plugin-sdk";
import { adminRoutes } from "./server/admin-routes";
import { disconnectPerson, openConnection } from "./server/connect";
import { Problem, readOwner } from "./server/planka";
import { encryptionProblem, KEY_VARIABLES } from "./server/secrets";
import { storeIn, storeOf } from "./server/store";

/**
 * Planka boards in Mailflare. An administrator connects one Planka server with their key; each person then gets a key of their own, so
 * everybody sees and changes only what Planka lets them.
 */
export default definePlugin({
	id: "mailflare-app-planka",
	version: "1.1.0",
	mailflare: ">=0.6.5",
	name: "Planka",
	description: "Your Planka boards and cards in the app menu, and cards made from emails.",
	capabilities: ["storage", "env", "http", "messages:read"],
	env: [...KEY_VARIABLES],
	configError: encryptionProblem,
	routes: adminRoutes,
	registers: {
		"setup.checks": [
			{
				id: "connection",
				title: "Planka connection",
				run: async (ctx) => {
					const missing = encryptionProblem(ctx.env ?? {});
					if (missing) return { status: "missing", message: "Planka is off: there is no key to encrypt with", fix: missing };
					const fix = "Open Admin → Updates → Planka → Settings and connect it with a Planka administrator's API key.";
					try {
						const access = await openConnection(storeOf(ctx));
						if (!access) return { status: "warning", message: "Planka is not connected yet", fix };
						const owner = await readOwner(access);
						return owner.isAdmin ? { status: "ok", message: `Connected to ${new URL(access.url).host} as ${owner.name}` } : { status: "invalid", message: `${owner.name} is no longer an administrator in Planka`, fix };
					} catch (error) {
						if (!(error instanceof Problem)) throw error;
						return { status: "invalid", message: error.message, fix };
					}
				},
			},
		],
		tools: async () => (await import("./server/tools")).plankaTools,
		"account.events": [{ id: "planka-key", event: "user.deleted", handler: ({ env, userId }) => disconnectPerson(storeIn(env as CloudflareEnv), userId) }],
	},
});
