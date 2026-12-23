import { encryptionProblem, seal, unseal } from "./secrets";
import { adminKeyGone, createKey, keyPrefix, listAccounts, plankaAddress, Problem, readOwner, removeKey } from "./planka";
import { claimPerson, deleteConnection, deletePerson, findPersonByAccount, forgetPerson, listPeople, readConnection, readPerson, saveConnection, savePerson, storeIn, type Store } from "./store";
import type { Access, Account, Person, PersonState } from "./types";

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

/** What a person's record means for them: an account that was only picked is not tried yet. */
export const personState = (person: Person | null | undefined): PersonState => (!person || person.state === "assigned" ? "available" : person.state);

/** The administrator's own access, which makes and removes other people's keys. Null when Planka is not connected. */
export async function openConnection(store: Store): Promise<Access | null> {
	const connection = await readConnection(store);
	if (!connection) return null;
	const key = await unseal(store.variables, connection.key, connectionContext(connection.url));
	if (!key) throw new Problem("The saved Planka key cannot be read, because the encryption key on the server changed. An administrator has to connect Planka again.", 409);
	return { url: connection.url, key, plankaUserId: connection.userId };
}

/** Connects this installation to a Planka server with an administrator's key. */
export async function connectPlanka(store: Store, input: { url: string; key: string }): Promise<void> {
	const problem = encryptionProblem(store.variables);
	if (problem) throw new Problem(problem, 409);
	const url = plankaAddress(input.url);
	if (!url) throw new Problem("Enter the public address of your Planka, starting with https://", 400);
	const key = input.key.trim();
	const owner = await readOwner({ url, key });
	if (!owner.isAdmin) throw new Problem(`This key belongs to ${owner.name}, who is not an administrator in Planka`, 400);
	const previous = await readConnection(store);
	if (previous && previous.url !== url) await disconnectPlanka(store);
	else if (previous && previous.userId !== owner.id) {
		// Whoever used the previous administrator's key as their own needs one of their own now.
		const userId = await findPersonByAccount(store, previous.userId);
		const person = userId && (await readPerson(store, userId));
		if (userId && person && person.state === "connected") await dropKey(store, userId, person);
	}
	await saveConnection(store, { url, userId: owner.id, name: owner.name, key: await seal(store.variables, key, connectionContext(url)) });
}

/** Forgets the server and everybody's keys. Returns how many keys could not be removed in Planka itself. */
export async function disconnectPlanka(store: Store): Promise<number> {
	const admin = await adminAccounts(store);
	let left = 0;
	for (let people = await listPeople(store); people.length; people = await listPeople(store)) {
		for (const { id, data } of people) {
			if (!(await revokeKey(data, admin))) left += 1;
			await forgetPerson(store, id);
		}
	}
	// Last, so that a disconnection that was cut short can be repeated.
	await deleteConnection(store);
	return left;
}

/** Forgets a key that no longer works, but not whose it was. The next use looks in Planka whether a new one can be made. */
const dropKey = (store: Store, userId: string, { plankaUserId, prefix }: Extract<Person, { state: "connected" }>) => savePerson(store, userId, { state: "key_exists", plankaUserId, prefix });

type AdminAccounts = { access: Access; accounts: Account[] } | null;

/** Null when Planka does not answer or no longer accepts the administrator's key; forgetting someone must work even then. */
async function adminAccounts(store: Store): Promise<AdminAccounts> {
	try {
		const access = await openConnection(store);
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

/** For an account that is deleted in Mailflare. */
export async function disconnectPerson(store: Store, userId: string): Promise<void> {
	const person = await readPerson(store, userId);
	if (person?.state === "connected" && person.key) await revokeKey(person, await adminAccounts(store));
	await forgetPerson(store, userId);
}

/**
 * Gives a person the Planka account an administrator picked, in place of the one they had. Their key is made when they
 * use it. A key that was not made here stays until the administrator says that it may go.
 */
export async function assignPerson(store: Store, userId: string, { plankaUserId, replace }: { plankaUserId: string; replace: boolean }): Promise<void> {
	const access = await openConnection(store);
	if (!access) throw new Problem("Planka is not connected any more", 409);
	const accounts = await listAccounts(access);
	const account = accounts.find((entry) => entry.id === plankaUserId);
	if (!account) throw new Problem("This Planka account is not there any more", 404);
	const [holder, person] = await Promise.all([findPersonByAccount(store, account.id), readPerson(store, userId)]);
	// Planka has one key per account, so two people cannot share one.
	if (holder && holder !== userId) throw new Problem("That Planka account is already connected to someone else", 409);
	if (!replace && person && "plankaUserId" in person && person.plankaUserId === account.id) return;
	if (person) await revokeKey(person, { access, accounts });
	const hasOtherKey = !!account.keyPrefix && account.id !== access.plankaUserId;
	if (hasOtherKey && replace) await removeKey(access, account.id);
	await savePerson(store, userId, hasOtherKey && !replace ? { state: "key_exists", plankaUserId: account.id, prefix: null } : { state: "assigned", plankaUserId: account.id });
}

/**
 * Gives a person their own Planka key, made with the administrator's. Their Planka account is the one with the address they
 * sign in to Mailflare with, or the one an administrator picked. A key that was not made here is only replaced when asked.
 */
export async function connectPerson(env: CloudflareEnv, user: User, { replace = false }: { replace?: boolean } = {}): Promise<PersonState> {
	const store = storeIn(env);
	const [admin, known] = await Promise.all([openConnection(store), readPerson(store, user.id)]);
	if (!admin) return "off";
	const earlier = known?.state === "assigned" || known?.state === "key_exists" ? known : null;
	if (!(await claimPerson(env, user.id))) return personState(await readPerson(store, user.id));
	try {
		const person = await findKey(store, user, admin, earlier, replace);
		await savePerson(store, user.id, person);
		return personState(person);
	} catch (error) {
		await (earlier ? savePerson(store, user.id, earlier) : deletePerson(store, user.id));
		throw error;
	}
}

/** `earlier` is what is known about the person's Planka account already. */
async function findKey(store: Store, user: User, admin: Access, earlier: Extract<Person, { state: "assigned" | "key_exists" }> | null, replace: boolean): Promise<Person> {
	const address = user.email.toLowerCase();
	const account = (await listAccounts(admin)).find((entry) => (earlier ? entry.id === earlier.plankaUserId : entry.email.toLowerCase() === address));
	if (!account) return { state: "none" };
	const holder = await findPersonByAccount(store, account.id);
	if (holder && holder !== user.id) return { state: "none" };
	const connected = { state: "connected", plankaUserId: account.id, name: account.name } as const;
	// A new key for the administrator would end the one everything here depends on.
	if (account.id === admin.plankaUserId) return { ...connected, key: null, prefix: null };
	// Planka may still list a key that was made here earlier, and replacing that one breaks nothing.
	const isOurs = earlier?.state === "key_exists" && earlier.prefix === account.keyPrefix;
	if (account.keyPrefix && !isOurs && !replace) return { state: "key_exists", plankaUserId: account.id, prefix: null };
	const key = await createKey(admin, account.id);
	return { ...connected, key: await seal(store.variables, key, personContext(user.id, admin.url)), prefix: keyPrefix(key) };
}

/** This person's own access. Connects them first when nothing stands in the way. */
async function openPerson(env: CloudflareEnv, user: User): Promise<{ access: Access; person: Extract<Person, { state: "connected" }> }> {
	const store = storeIn(env);
	const known = await readPerson(store, user.id);
	const state = known?.state === "connected" ? "connected" : await connectPerson(env, user);
	const person = known?.state === "connected" ? known : await readPerson(store, user.id);
	if (state !== "connected" || person?.state !== "connected") throw new NotConnected(state === "connected" ? "available" : state, user.email);
	const admin = await openConnection(store);
	if (!admin) throw new NotConnected("off", user.email);
	if (!person.key) return { access: admin, person };
	const key = await unseal(store.variables, person.key, personContext(user.id, admin.url));
	if (!key) {
		// The encryption variable changed since. The administrator connected again with the new one, so this key is made again too.
		await dropKey(store, user.id, person);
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
		await dropKey(storeIn(env), user.id, person);
		return work((await openPerson(env, user)).access);
	}
}
