import { encryptionProblem, seal, unseal, type Variables } from "./secrets";
import { adminKeyGone, createKey, keyPrefix, listAccounts, plankaAddress, Problem, readOwner, removeKey } from "./planka";
import { claimPerson, clearPeople, deleteConnection, deletePerson, findPersonByAccount, forgetPerson, listPeople, readConnection, readPerson, saveConnection, savePerson } from "./store";
import type { Access, Account, Person, PersonState } from "./types";

const variables = (env: CloudflareEnv) => env as unknown as Variables;
const connectionContext = (url: string) => `planka:connection:${url}`;
const personContext = (userId: string, url: string) => `planka:person:${userId}:${url}`;

type User = { id: string; email: string };

/** Planka cannot be used by this person right now. `state` says what stands in the way. */
export class NotConnected extends Problem {
	constructor(readonly state: Exclude<PersonState, "connected">, email: string) {
		super({
			off: "Planka is not set up yet. An administrator can connect it under Admin → Updates → Planka → Settings.",
			none: `No Planka account uses ${email}. Ask an administrator to add you in Planka, or to link your account.`,
			key_exists: "Your Planka account already has an API key that was not made here.",
			connecting: "Planka is being connected for you. Try again in a moment.",
			available: "Planka is being connected for you. Try again in a moment.",
		}[state], 409);
	}
}

/** The administrator's own access, which makes and removes other people's keys. Null when Planka is not connected. */
export async function openConnection(env: CloudflareEnv): Promise<Access | null> {
	const connection = await readConnection(env);
	if (!connection) return null;
	const key = await unseal(variables(env), connection.key, connectionContext(connection.url));
	if (!key) throw new Problem("The saved Planka key cannot be read, because the encryption key on the server changed. An administrator has to connect Planka again.", 409);
	return { url: connection.url, key, plankaUserId: connection.userId };
}

/** Connects this installation to a Planka server with an administrator's key. */
export async function connectPlanka(env: CloudflareEnv, input: { url: string; key: string }): Promise<void> {
	const problem = encryptionProblem(variables(env));
	if (problem) throw new Problem(problem, 409);
	const url = plankaAddress(input.url);
	if (!url) throw new Problem("Enter the public address of your Planka, starting with https://", 400);
	const key = input.key.trim();
	const owner = await readOwner({ url, key });
	if (!owner.isAdmin) throw new Problem(`This key belongs to ${owner.name}, who is not an administrator in Planka`, 400);
	const previous = await readConnection(env);
	if (previous && previous.url !== url) await disconnectPlanka(env);
	// Whoever used the previous administrator's key as their own needs one of their own now.
	else if (previous && previous.userId !== owner.id) for (const [userId, person] of await listPeople(env)) if (person.state === "connected" && !person.key) await dropKey(env, userId, person);
	await saveConnection(env, { url, userId: owner.id, name: owner.name, key: await seal(variables(env), key, connectionContext(url)) });
}

/** Forgets the server and everybody's keys. Returns how many keys could not be removed in Planka itself. */
export async function disconnectPlanka(env: CloudflareEnv): Promise<number> {
	const people = [...(await listPeople(env)).values()].filter((person) => person.state === "connected" && person.key);
	let left = 0;
	if (people.length) {
		const accounts = await adminAccounts(env);
		for (const person of people) if (!(await revokeKey(person, accounts))) left += 1;
	}
	await clearPeople(env);
	await deleteConnection(env);
	return left;
}

/** Forgets a key that no longer works, but not whose it was. The next use looks in Planka whether a new one can be made. */
const dropKey = (env: CloudflareEnv, userId: string, { plankaUserId, prefix }: Extract<Person, { state: "connected" }>) => savePerson(env, userId, { state: "key_exists", plankaUserId, prefix });

type AdminAccounts = { access: Access; accounts: Account[] } | null;

/** Null when Planka does not answer or no longer accepts the administrator's key; forgetting someone must work even then. */
async function adminAccounts(env: CloudflareEnv): Promise<AdminAccounts> {
	try {
		const access = await openConnection(env);
		return access && { access, accounts: await listAccounts(access) };
	} catch (error) {
		if (error instanceof Problem) return null;
		throw error;
	}
}

/** Removes the key made for a person, unless it was replaced in Planka since: then something else uses it. */
async function revokeKey(person: Person, admin: AdminAccounts): Promise<boolean> {
	if (person.state !== "connected" || !person.key) return true;
	if (!admin) return false;
	const account = admin.accounts.find((entry) => entry.id === person.plankaUserId);
	if (!account || account.keyPrefix !== person.prefix) return true;
	try {
		await removeKey(admin.access, account.id);
		return true;
	} catch (error) {
		if (error instanceof Problem) return false;
		throw error;
	}
}

export async function disconnectPerson(env: CloudflareEnv, userId: string): Promise<void> {
	const person = await readPerson(env, userId);
	if (person?.state === "connected" && person.key) await revokeKey(person, await adminAccounts(env));
	await forgetPerson(env, userId);
}

/**
 * Gives a person their own Planka key, made with the administrator's. Their Planka account is the one with the address they
 * sign in to Mailflare with, or the one an administrator picked. A key that was not made here is only replaced when asked.
 */
export async function connectPerson(env: CloudflareEnv, user: User, options: { plankaUserId?: string; replace?: boolean } = {}): Promise<PersonState> {
	const [admin, known] = await Promise.all([openConnection(env), readPerson(env, user.id)]);
	if (!admin) return "off";
	const earlier = known?.state === "key_exists" ? known : null;
	if (!(await claimPerson(env, user.id))) return (await readPerson(env, user.id))?.state ?? "available";
	try {
		const person = await findKey(env, user, admin, { plankaUserId: earlier?.plankaUserId, prefix: earlier?.prefix, ...options });
		await savePerson(env, user.id, person);
		return person.state;
	} catch (error) {
		await (earlier ? savePerson(env, user.id, earlier) : deletePerson(env, user.id));
		throw error;
	}
}

/** `prefix` is the key made here earlier: Planka may still list it, and replacing that one breaks nothing. */
async function findKey(env: CloudflareEnv, user: User, admin: Access, { plankaUserId, prefix, replace }: { plankaUserId?: string; prefix?: string | null; replace?: boolean }): Promise<Person> {
	const address = user.email.toLowerCase();
	const account = (await listAccounts(admin)).find((entry) => (plankaUserId ? entry.id === plankaUserId : entry.email.toLowerCase() === address));
	if (!account) return { state: "none" };
	const holder = await findPersonByAccount(env, account.id);
	if (holder && holder !== user.id) return { state: "none" };
	const connected = { state: "connected", plankaUserId: account.id, name: account.name } as const;
	// A new key for the administrator would end the one everything here depends on.
	if (account.id === admin.plankaUserId) return { ...connected, key: null, prefix: null };
	if (account.keyPrefix && account.keyPrefix !== prefix && !replace) return { state: "key_exists", plankaUserId: account.id, prefix: null };
	const key = await createKey(admin, account.id);
	return { ...connected, key: await seal(variables(env), key, personContext(user.id, admin.url)), prefix: keyPrefix(key) };
}

/** Connects a person to the Planka account an administrator picked, in place of the one they had. */
export async function linkPerson(env: CloudflareEnv, user: User, choice: { plankaUserId: string; replace: boolean }): Promise<void> {
	const holder = await findPersonByAccount(env, choice.plankaUserId);
	// Asked before anything changes: Planka has one key per account, so two people cannot share one.
	if (holder && holder !== user.id) throw new Problem("That Planka account is already connected to someone else", 409);
	if (!holder) await disconnectPerson(env, user.id);
	await connectPerson(env, user, choice);
}

/** This person's own access. Connects them first when nothing stands in the way. */
async function openPerson(env: CloudflareEnv, user: User): Promise<{ access: Access; person: Extract<Person, { state: "connected" }> }> {
	const known = await readPerson(env, user.id);
	const state = known?.state === "connected" ? "connected" : await connectPerson(env, user);
	const person = known?.state === "connected" ? known : await readPerson(env, user.id);
	if (state !== "connected" || person?.state !== "connected") throw new NotConnected(state === "connected" ? "available" : state, user.email);
	const admin = await openConnection(env);
	if (!admin) throw new NotConnected("off", user.email);
	if (!person.key) return { access: admin, person };
	const key = await unseal(variables(env), person.key, personContext(user.id, admin.url));
	if (!key) {
		// The encryption variable changed since. The administrator connected again with the new one, so this key is made again too.
		await dropKey(env, user.id, person);
		return openPerson(env, user);
	}
	return { access: { url: admin.url, key, plankaUserId: person.plankaUserId }, person };
}

/** Runs `work` as this person, with their own rights in Planka. */
export async function asPerson<T>(env: CloudflareEnv, user: User, work: (access: Access) => Promise<T>): Promise<T> {
	const { access, person } = await openPerson(env, user);
	try {
		return await work(access);
	} catch (error) {
		if (!(error instanceof Problem) || error.status !== 401) throw error;
		if (!person.key) throw adminKeyGone();
		// Their key was removed or replaced in Planka since. Nothing was done yet, so connect again and repeat it once.
		await dropKey(env, user.id, person);
		return work((await openPerson(env, user)).access);
	}
}
