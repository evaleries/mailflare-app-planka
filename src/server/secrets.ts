/**
 * Planka API keys are needed again for every request, so they are encrypted (AES-256-GCM), not hashed. The key is one of the
 * installation's own encryption variables. A saved value names the variable it was made with, so adding another one
 * later does not make it unreadable.
 */
export const KEY_VARIABLES = ["PLUGIN_ENCRYPTION_KEY", "MCP_ENCRYPTION_KEY", "MAILFLARE_ENCRYPTION_KEY"] as const;
const MIN_KEY_LENGTH = 16;

export type Variables = Readonly<Record<string, string | undefined>>;

const usable = (env: Variables, name: string) => (env[name]?.length ?? 0) >= MIN_KEY_LENGTH;

/** Why keys cannot be stored on this installation, or null when they can. */
export function encryptionProblem(env: Variables): string | null {
	if (KEY_VARIABLES.some((name) => usable(env, name))) return null;
	const short = KEY_VARIABLES.find((name) => env[name]);
	return short ? `${short} is too short: use ${MIN_KEY_LENGTH} characters or more` : `Set PLUGIN_ENCRYPTION_KEY (${MIN_KEY_LENGTH} characters or more) on the server, so Planka keys can be stored encrypted`;
}

async function cryptoKey(env: Variables, name: string): Promise<CryptoKey> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(env[name]));
	return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
const fromBase64 = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));

/** `context` ties the value to one person and one Planka address, so it cannot be moved to a server that would receive it. */
export async function seal(env: Variables, secret: string, context: string): Promise<string> {
	const name = KEY_VARIABLES.find((candidate) => usable(env, candidate));
	if (!name) throw new Error(encryptionProblem(env)!);
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(context) }, await cryptoKey(env, name), new TextEncoder().encode(secret));
	return `v1.${name}.${toBase64(iv)}.${toBase64(new Uint8Array(data))}`;
}

/** The secret, or null when it cannot be read any more (the encryption variable changed or is gone). */
export async function unseal(env: Variables, stored: string, context: string): Promise<string | null> {
	const [version, name, iv, data] = stored.split(".");
	if (version !== "v1" || !usable(env, name)) return null;
	try {
		const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(iv), additionalData: new TextEncoder().encode(context) }, await cryptoKey(env, name), fromBase64(data));
		return new TextDecoder().decode(plain);
	} catch {
		return null;
	}
}
