import assert from "node:assert/strict";
import test from "node:test";
import { loadApp } from "../../../tests/helpers/real-db.mjs";
import { fakePlanka, PLANKA } from "./fake-planka.mjs";

const { app, newDatabase } = await loadApp("mailflare-app-planka", `
	export { dispatchPluginRoute } from "./src/lib/plugins/routes.ts";
	export { emitAccountEvent } from "./src/lib/apps/registers.ts";
	export { activeTools } from "./src/lib/tools/registry.ts";
	export { createSession } from "./src/lib/auth/session.ts";
	export { encryptionProblem, seal, unseal } from "./packages/plugin-mailflare-app-planka/src/server/secrets.ts";
	export { cardTitle } from "./packages/plugin-mailflare-app-planka/src/server/email-utils.ts";
`, { mocks: {
	"next/headers": 'export const cookies = async () => ({ get: (name) => (name === "ep_session" && globalThis.plankaTestCookie ? { name, value: globalThis.plankaTestCookie } : undefined), getAll: () => [], set() {}, delete() {} }); export const headers = async () => new Headers();',
	"@/plugins/generated": 'import planka from "./packages/plugin-mailflare-app-planka/src/index.ts"; export const plugins = [planka];',
	"@/plugins/generated-video": "export const videoProviders = [];",
	"@/plugins/generated-mail": "export const mailConnectors = [];",
} });

/** Boss is the primary administrator here and in Planka; Ann and Ben have Planka accounts with their address, Cat's has another address. */
async function setup(t, { variables = { PLUGIN_ENCRYPTION_KEY: "a-key-only-for-tests" }, connected = true } = {}) {
	const { env: database, sqlite } = await newDatabase(t, `
		INSERT INTO users (id, email, password_hash, name, role, is_primary_admin, created_at) VALUES
			('boss', 'boss@example.com', 'hash', 'Boss', 'admin', 1, 1), ('ann', 'Ann@example.com', 'hash', 'Ann', 'user', 0, 1),
			('ben', 'ben@example.com', 'hash', 'Ben', 'user', 0, 1), ('cat', 'cat@example.com', 'hash', 'Cat', 'user', 0, 1);
		INSERT INTO domains (id, user_id, hostname, zone_id, status, created_at) VALUES ('d', 'boss', 'example.com', 'z', 'active', 1);
		INSERT INTO mailboxes (id, user_id, domain_id, local_part, type, created_at) VALUES ('mb', 'ann', 'd', 'ann', 'personal', 1);
		INSERT INTO messages (id, user_id, mailbox_id, thread_id, direction, from_addr, to_addr, subject, status, text_body, created_at) VALUES
			('m1', 'ann', 'mb', 't', 'inbound', 'Dan <dan@else.example>', 'ann@example.com', 'Refund', 'received', 'Hi [click](https://evil.example)\n![x](https://evil.example/p.png)\n\nOn Mon, Dec 21, 2026 at 9:00 AM Ann <ann@example.com> wrote:\n> the old text', 1766480000),
			('m2', 'ann', 'mb', 't', 'inbound', 'dan@else.example', 'ann@example.com', 'Re: Fwd: Refund', 'received', 'Any news?', 1766490000);
	`);
	const planka = fakePlanka();
	const accounts = { boss: planka.addUser("Boss", "boss@example.com", "admin"), ann: planka.addUser("Ann", "ann@example.com"), ben: planka.addUser("Ben", "ben@example.com"), cat: planka.addUser("Cat", "cat@other.example") };
	const support = planka.addBoard("Support", { [accounts.boss.id]: "editor", [accounts.ann.id]: "editor" });
	const readOnly = planka.addBoard("Read only", { [accounts.ann.id]: "viewer" });
	const env = { ...database, ...variables };
	globalThis.__mailflareNodeEnv = env;
	globalThis.__mailflarePublicFetch = planka.handle;
	t.after(() => {
		delete globalThis.__mailflareNodeEnv;
		delete globalThis.__mailflarePublicFetch;
	});
	const sessions = Object.fromEntries(await Promise.all(Object.keys(accounts).map(async (id) => [id, await app.createSession(env, id)])));
	async function call(who, method, path, body) {
		globalThis.plankaTestCookie = sessions[who];
		const request = new Request(`http://localhost/api/plugins/mailflare-app-planka/${path}`, { method, headers: { origin: "http://localhost" }, body: body && JSON.stringify(body) });
		const response = await app.dispatchPluginRoute(env, request, "mailflare-app-planka", path.split("/"));
		return { status: response.status, data: await response.json() };
	}
	const adminKey = planka.makeKey(accounts.boss);
	const connect = (input) => call("boss", "PUT", "admin/connection", { url: PLANKA, key: adminKey, ...input });
	if (connected) assert.equal((await connect()).status, 200);
	return { env, sqlite, planka, accounts, support, readOnly, call, connect, adminKey };
}

const keysMade = (planka) => planka.requests.filter((request) => request.endsWith("/api-key")).length;

test("only the primary administrator connects Planka, with an administrator's key and a public https address", async (t) => {
	const { sqlite, planka, accounts, call, connect, adminKey } = await setup(t, { connected: false });
	assert.equal((await call("ann", "PUT", "admin/connection", { url: PLANKA, key: adminKey })).status, 403);
	for (const url of ["http://planka.example.com", "https://localhost", "https://192.168.1.4", "planka"]) assert.equal((await connect({ url })).status, 400, url);
	assert.equal((await connect({ key: planka.makeKey(accounts.ann) })).status, 400);
	// 401 would sign the person out of Mailflare.
	assert.equal((await connect({ key: "wrong_key" })).status, 409);
	assert.equal((await call("ann", "GET", "boards")).data.state, "off");
	assert.equal((await connect()).status, 200);
	const stored = JSON.stringify(sqlite.prepare("SELECT data FROM plugin_records").all());
	assert.ok(!stored.includes(adminKey.split("_")[1]), "the key is not stored in plain text");
});

test("a person gets one key of their own on first use, also from two tabs at once, and works with their own rights", async (t) => {
	const { planka, accounts, support, readOnly, call } = await setup(t);
	const tabs = await Promise.all([call("ann", "GET", "boards"), call("ann", "GET", "boards")]);
	assert.ok(tabs.some((tab) => tab.status === 200) && tabs.every((tab) => tab.status === 200 || tab.data.state === "connecting"));
	assert.equal(keysMade(planka), 1);
	assert.deepEqual((await call("ann", "GET", "boards")).data.map((board) => [board.name, board.canEdit]), [["Support", true], ["Read only", false]]);

	const { data } = await call("ann", "POST", "cards", { boardId: support.id, listId: support.todo, name: "Call back", description: "", dueDate: null, messageId: null, includeText: false });
	assert.equal(planka.cards.find((card) => card.id === data.id).creatorUserId, accounts.ann.id);
	assert.equal((await call("ann", "POST", "cards", { boardId: readOnly.id, listId: readOnly.todo, name: "x", description: "", dueDate: null, messageId: null, includeText: false })).status, 403);
	assert.equal((await call("ben", "GET", `boards/${support.id}`)).status, 404);
	assert.equal((await call("cat", "GET", "boards")).data.state, "none");
});

test("a key that was not made here is replaced only when asked, and the administrator's own key never", async (t) => {
	const { planka, accounts, call, adminKey } = await setup(t);
	const other = planka.makeKey(accounts.ann);
	assert.equal((await call("ann", "GET", "boards")).data.state, "key_exists");
	assert.equal(accounts.ann.key, other);
	assert.equal((await call("ann", "POST", "replace-key")).data.state, "connected");
	assert.notEqual(accounts.ann.key, other);

	assert.equal((await call("boss", "POST", "replace-key")).data.state, "connected");
	assert.equal((await call("boss", "GET", "boards")).status, 200);
	assert.equal(accounts.boss.key, adminKey);
});

test("a key that stops working is made again, and a revoked administrator key says who can repair it", async (t) => {
	const { accounts, call } = await setup(t);
	await call("ann", "GET", "boards");
	accounts.ann.key = null;
	assert.equal((await call("ann", "GET", "boards")).status, 200);
	assert.ok(accounts.ann.key);

	await call("boss", "GET", "boards");
	accounts.boss.key = null;
	for (const who of ["boss", "ben"]) {
		const answer = await call(who, "GET", "boards");
		assert.equal(answer.status, 409);
		assert.match(answer.data.error, /administrator has to connect Planka again/);
	}
});

test("after the encryption variable changed, connecting again repairs everybody without asking them", async (t) => {
	const { env, planka, accounts, call, connect } = await setup(t);
	await call("ann", "GET", "boards");
	await call("ben", "GET", "boards");
	env.PLUGIN_ENCRYPTION_KEY = "a-completely-new-key";
	assert.match((await call("ann", "GET", "boards")).data.error, /encryption key on the server changed/);
	const taken = planka.makeKey(accounts.ben);
	assert.equal((await connect()).status, 200);
	assert.equal((await call("ann", "GET", "boards")).status, 200);
	// Something else uses Ben's account by now.
	assert.equal((await call("ben", "GET", "boards")).data.state, "key_exists");
	assert.equal(accounts.ben.key, taken);
});

test("an administrator links an account with another address, but not one that is taken", async (t) => {
	const { accounts, call } = await setup(t);
	await call("ben", "GET", "boards");
	assert.equal((await call("boss", "PUT", "admin/people/cat", { plankaUserId: accounts.ben.id, replace: false })).status, 409);
	const { data } = await call("boss", "PUT", "admin/people/cat", { plankaUserId: accounts.cat.id, replace: false });
	assert.equal(data.people.find((person) => person.id === "cat").state, "connected");
	// The choice outlives the key: her address alone would not find the account again.
	accounts.cat.key = null;
	assert.equal((await call("cat", "GET", "boards")).status, 200);
});

test("a card from an email carries harmless text, and shows on the whole conversation to those who may read it", async (t) => {
	const { planka, support, call } = await setup(t);
	assert.equal((await call("ann", "GET", "emails/m2/title")).data.title, "Refund");
	const card = { boardId: support.id, listId: support.todo, name: "Refund Dan", description: "Check the invoice", dueDate: null, messageId: "m1", includeText: true };
	const made = await call("ann", "POST", "cards", card);
	const { description } = planka.cards.find((entry) => entry.id === made.data.id);
	assert.match(description, /^Check the invoice\n/);
	assert.match(description, /\[Open the email\]\(http:\/\/localhost\/inbox\/m1\)/);
	assert.ok(description.includes("Hi \\[click\\](https://evil.example)") && description.includes("!\\[x\\]("), description);
	assert.ok(!description.includes("the old text"), "quoted replies are left out");

	const shown = async (who, id) => (await call(who, "GET", `emails/${id}`)).data.cards?.map((entry) => [entry.name, entry.list, entry.done]);
	assert.deepEqual(await shown("ann", "m2"), [["Refund Dan", "To do", false]]);
	assert.equal((await call("ann", "PATCH", `cards/${made.data.id}`, { boardId: support.id, listId: support.done })).status, 200);
	assert.deepEqual(await shown("ann", "m1"), [["Refund Dan", "Done", true]]);
	planka.cards.find((entry) => entry.id === made.data.id).listId = support.trash;
	assert.deepEqual(await shown("ann", "m1"), [["Refund Dan", null, false]]);
	planka.cards.length = 0;
	assert.deepEqual(await shown("ann", "m1"), []);

	await call("ben", "GET", "boards");
	assert.equal((await call("ben", "GET", "emails/m1")).status, 404);
	assert.equal((await call("ben", "GET", "emails/m1/title")).status, 404);
	assert.equal((await call("ben", "POST", "cards", card)).status, 404);
	assert.equal(planka.cards.length, 0);
});

test("deleting an account or disconnecting removes the keys made here, and only those", async (t) => {
	const { env, sqlite, planka, accounts, call, adminKey } = await setup(t);
	for (const who of ["ann", "ben", "boss"]) await call(who, "GET", "boards");
	await app.emitAccountEvent(env, "user.deleted", { userId: "ann" });
	assert.equal(accounts.ann.key, null);
	const newer = planka.makeKey(accounts.ben);
	assert.deepEqual((await call("boss", "DELETE", "admin/connection")).data, { keysLeft: 0 });
	assert.equal(accounts.ben.key, newer);
	assert.equal(accounts.boss.key, adminKey);
	assert.equal(sqlite.prepare("SELECT count(*) AS n FROM plugin_records WHERE collection <> 'links'").get().n, 0);
});

test("the assistant finds cards, and only proposes new ones", async (t) => {
	const { env, planka, support, readOnly, call } = await setup(t);
	const user = { id: "ann", role: "user", email: "ann@example.com" };
	const tools = Object.fromEntries((await app.activeTools(env, user)).map((tool) => [tool.name, tool]));
	const run = (name, input) => tools[name].run({ env, user }, tools[name].inputSchema.parse(input));
	const add = (name, listId, dueDate) => call("ann", "POST", "cards", { boardId: support.id, listId, name, description: "", dueDate, messageId: null, includeText: false });
	await add("Pay the hosting bill", support.todo, "2026-12-20T12:00:00.000Z");
	await add("Pay the domain", support.done, "2026-12-20T12:00:00.000Z");
	const names = async (input) => (await run("find_planka_cards", input)).cards.map((card) => card.name);
	assert.deepEqual(await names({ query: "PAY" }), ["Pay the hosting bill", "Pay the domain"]);
	assert.deepEqual(await names({ dueBefore: "2026-12-31T00:00:00Z" }), ["Pay the hosting bill"]);

	const before = planka.cards.length;
	const proposal = await run("create_planka_card", { name: "Answer Dan", emailId: "m1", boardId: support.id });
	assert.equal(proposal.status, "confirmation_required");
	assert.equal(planka.cards.length, before);
	const draft = `drafts/${proposal.reviewUrl.split("=")[1]}`;
	assert.equal((await call("ann", "GET", draft)).data.name, "Answer Dan");
	assert.equal((await call("ben", "GET", draft)).status, 404);
	await assert.rejects(run("create_planka_card", { name: "x", boardId: readOnly.id }), /cannot add cards/);
	await assert.rejects(run("create_planka_card", { name: "x", emailId: "someone-elses" }), /Email not found/);
});

test("without an encryption variable the app is off", async (t) => {
	const { call } = await setup(t, { variables: {}, connected: false });
	assert.equal((await call("boss", "GET", "admin")).status, 404);
	assert.match(app.encryptionProblem({}), /Set PLUGIN_ENCRYPTION_KEY/);
	assert.match(app.encryptionProblem({ MCP_ENCRYPTION_KEY: "short" }), /MCP_ENCRYPTION_KEY is too short/);
});

test("a stored key opens only for the person and server it was saved for, and survives a second variable", async () => {
	const old = { MCP_ENCRYPTION_KEY: "the-first-key-of-this-server" };
	const stored = await app.seal(old, "secret", "ann at planka");
	assert.equal(await app.unseal({ ...old, PLUGIN_ENCRYPTION_KEY: "added-some-time-later" }, stored, "ann at planka"), "secret");
	assert.equal(await app.unseal(old, stored, "ann at another server"), null);
	assert.equal(await app.unseal({ MCP_ENCRYPTION_KEY: "a-different-key-entirely" }, stored, "ann at planka"), null);
});

test("a card's title is the subject without reply and forward marks", () => {
	assert.deepEqual(["Re: RE:Fwd: Order 5", "Refund: order 5", "Re:"].map(app.cardTitle), ["Order 5", "Refund: order 5", ""]);
});
