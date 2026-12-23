import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import { build } from "esbuild";
import { loadApp } from "../../../tests/helpers/real-db.mjs";
import { fakePlanka, PLANKA } from "./fake-planka.mjs";

const { app, newDatabase } = await loadApp("mailflare-app-planka", `
	export { dispatchPluginRoute } from "./src/lib/plugins/routes.ts";
	export { dispatchAppRoute } from "./src/plugins/app-routes.ts";
	export { emitAccountEvent } from "./src/lib/apps/registers.ts";
	export { activeTools } from "./src/lib/tools/registry.ts";
	export { createSession } from "./src/lib/auth/session.ts";
	export { encryptionProblem, seal, unseal } from "./packages/plugin-mailflare-app-planka/src/server/secrets.ts";
	export { cardTitle } from "./packages/plugin-mailflare-app-planka/src/server/email-utils.ts";
	export { mentionsToPlanka, moveBefore, moveOnBoard } from "./packages/plugin-mailflare-app-planka/src/components/card-utils.ts";
	export { LABEL_COLORS, labelStyle } from "./packages/plugin-mailflare-app-planka/src/components/label-chip.tsx";
`, { mocks: {
	"next/headers": 'export const cookies = async () => ({ get: (name) => (name === "ep_session" && globalThis.plankaTestCookie ? { name, value: globalThis.plankaTestCookie } : undefined), getAll: () => [], set() {}, delete() {} }); export const headers = async () => new Headers();',
	"@/plugins/generated": 'import planka from "./packages/plugin-mailflare-app-planka/src/index.ts"; export const plugins = [planka];',
	"./generated-app-routes": 'import planka from "./packages/plugin-mailflare-app-planka/src/routes.ts"; export const appRoutes = { "mailflare-app-planka": planka };',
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
	const request = (who, address, init, dispatch) => {
		globalThis.plankaTestCookie = sessions[who];
		return dispatch(new Request(`http://localhost/api/${address}`, { ...init, headers: { origin: "http://localhost", ...init.headers } }));
	};
	const send = async (who, method, address, body, dispatch, origin = "http://localhost") => {
		const response = await request(who, address, { method, headers: { origin }, body: body && JSON.stringify(body) }, dispatch);
		return { status: response.status, data: await response.json() };
	};
	const toApp = (path) => (incoming) => app.dispatchAppRoute(incoming, ["planka", ...path.split("?")[0].split("/")]);
	/** What a person does. */
	const call = (who, method, path, body, origin) => send(who, method, `planka/${path}`, body, toApp(path), origin);
	/** The same for files, which are no JSON. */
	const raw = (who, path, init = {}) => request(who, `planka/${path}`, init, toApp(path));
	/** What only the primary administrator may change. */
	const change = (who, method, path, body) => send(who, method, `plugins/mailflare-app-planka/${path}`, body, (request) => app.dispatchPluginRoute(env, request, "mailflare-app-planka", path.split("/")));
	const adminKey = planka.makeKey(accounts.boss);
	const connect = (input) => change("boss", "PUT", "connection", { url: PLANKA, key: adminKey, ...input });
	if (connected) assert.equal((await connect()).status, 200);
	return { env, sqlite, planka, accounts, support, readOnly, call, raw, change, connect, adminKey };
}

/** A card of Ann's in the support board. */
async function withCard(t) {
	const lab = await setup(t);
	const add = async (name, listId = lab.support.todo) => (await lab.call("ann", "POST", "cards", { boardId: lab.support.id, listId, name, description: "", dueDate: null, messageId: null, includeText: false })).data.id;
	return { ...lab, add, id: await add("Repair the van") };
}

const keysMade = (planka) => planka.requests.filter((request) => request.endsWith("/api-key")).length;

test("only the primary administrator connects Planka, with an administrator's key and a public https address", async (t) => {
	const { sqlite, planka, accounts, call, change, connect, adminKey } = await setup(t, { connected: false });
	assert.equal((await change("ann", "PUT", "connection", { url: PLANKA, key: adminKey })).status, 403);
	assert.equal((await call("ann", "GET", "admin")).status, 403);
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
	const { planka, accounts, call, change } = await setup(t);
	const link = (who, account, replace = false) => change("boss", "PUT", `people/${who}`, { plankaUserId: account.id, replace });
	const shown = async (who) => { const { state, plankaUserId } = (await call("boss", "GET", "admin")).data.people.find((person) => person.id === who); return [state, plankaUserId]; };
	await call("ben", "GET", "boards");
	assert.equal((await link("cat", accounts.ben)).status, 409);
	assert.equal((await link("cat", { id: "999" })).status, 404);

	assert.equal((await link("cat", accounts.cat)).status, 200);
	assert.deepEqual(await shown("cat"), ["available", accounts.cat.id]);
	// Promised to Cat, although she has not used it yet.
	assert.equal((await link("ann", accounts.cat)).status, 409);
	assert.equal(accounts.cat.key, null);
	assert.equal((await call("cat", "GET", "boards")).status, 200);
	assert.deepEqual(await shown("cat"), ["connected", accounts.cat.id]);
	// The choice outlives the key: her address alone would not find the account again.
	accounts.cat.key = null;
	assert.equal((await call("cat", "GET", "boards")).status, 200);

	// Another account: the key made for the first one goes, and one that something else uses stays until it may go.
	const dan = planka.addUser("Dan", "dan@other.example");
	const other = planka.makeKey(dan);
	await link("cat", dan);
	assert.equal(accounts.cat.key, null);
	assert.deepEqual(await shown("cat"), ["key_exists", dan.id]);
	assert.equal((await call("cat", "GET", "boards")).data.state, "key_exists");
	assert.equal(dan.key, other);
	await link("cat", dan, true);
	assert.equal((await call("cat", "GET", "boards")).status, 200);
	assert.notEqual(dan.key, other);
});

test("whoever is not signed in, or comes from another site, changes nothing", async (t) => {
	const { planka, support, call } = await setup(t);
	const card = { boardId: support.id, listId: support.todo, name: "x", description: "", dueDate: null, messageId: null, includeText: false };
	assert.equal((await call("nobody", "GET", "boards")).status, 401);
	assert.equal((await call("ann", "POST", "cards", card, "https://evil.example")).status, 401);
	assert.equal(planka.cards.length, 0);
});

test("a new administrator's key leaves the person who used the old one with their own account", async (t) => {
	const { planka, accounts, call, connect } = await setup(t);
	await call("boss", "GET", "boards");
	accounts.ann.role = "admin";
	assert.equal((await connect({ key: planka.makeKey(accounts.ann) })).status, 200);
	// The old key may still be in use elsewhere, so it is not replaced without asking.
	assert.equal((await call("boss", "GET", "boards")).data.state, "key_exists");
	assert.equal((await call("boss", "POST", "replace-key")).data.state, "connected");
	assert.equal((await call("boss", "GET", "boards")).status, 200);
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

test("a card comes with everything on it, and the board shows the same in short", async (t) => {
	const { planka, accounts, support, call, id } = await withCard(t);
	const { parts, shared } = planka;
	parts.labels.push({ id: "501", name: "Urgent", color: "berry-red", position: 1 });
	parts.cardLabels.push({ cardId: id, labelId: "501" });
	parts.cardMemberships.push({ cardId: id, userId: accounts.ann.id });
	parts.taskLists.push({ id: "511", cardId: id, name: "Parts", position: 1, showOnFrontOfCard: true, hideCompletedTasks: false });
	parts.tasks.push({ id: "522", taskListId: "511", name: "Fit it", position: 2, isCompleted: false, assigneeUserId: null, linkedCardId: null }, { id: "521", taskListId: "511", name: "Buy it", position: 1, isCompleted: true, assigneeUserId: null, linkedCardId: null });
	parts.attachments.push({ id: "531", cardId: id, type: "file", name: "Van", createdAt: "2026-12-02T10:00:00.000Z", data: { url: `${PLANKA}/attachments/531/download/van.png`, size: 9, mimeType: "image/png", thumbnailUrls: { outside360: `${PLANKA}/attachments/531/download/thumbnails/outside-360.png` } } });
	planka.cards[0].coverAttachmentId = "531";
	// One group is the board's own, the other takes its name and fields from the project.
	shared.groups.push({ id: "541", name: "Workshop" });
	shared.fields.push({ id: "551", baseCustomFieldGroupId: "541", customFieldGroupId: null, name: "Bay", position: 1, showOnFrontOfCard: true });
	parts.customFieldGroups.push({ id: "542", boardId: support.id, cardId: null, baseCustomFieldGroupId: null, name: "Van", position: 1 }, { id: "543", boardId: null, cardId: id, baseCustomFieldGroupId: "541", name: null, position: 2 });
	parts.customFields.push({ id: "552", baseCustomFieldGroupId: null, customFieldGroupId: "542", name: "Plate", position: 1, showOnFrontOfCard: false });
	parts.customFieldValues.push({ cardId: id, customFieldGroupId: "543", customFieldId: "551", content: "Bay 4" }, { cardId: id, customFieldGroupId: "542", customFieldId: "552", content: "B-VAN 1" });

	const card = (await call("ann", "GET", `cards/${id}`)).data;
	assert.deepEqual(card.taskLists[0].tasks.map((task) => [task.name, task.done]), [["Buy it", true], ["Fit it", false]]);
	assert.deepEqual(card.fieldGroups.find((group) => group.id === "543"), { id: "543", name: "Workshop", isShared: true, position: 2, fields: [{ id: "551", name: "Bay", position: 1, onFront: true }] });
	assert.deepEqual(card.fieldValues, { "543:551": "Bay 4", "542:552": "B-VAN 1" });
	assert.equal(card.creator, "Ann");

	parts.notifications.push({ cardId: id }, { cardId: id }, { cardId: "9999" });
	const board = (await call("ann", "GET", `boards/${support.id}`)).data;
	assert.equal(board.unread[id], 2);
	const { labels, members, mine, tasks, files, fields, cover } = board.lists[0].cards[0];
	assert.deepEqual({ labels, members, mine, tasks, files, fields, cover }, { labels: ["501"], members: [accounts.ann.id], mine: true, tasks: { done: 1, total: 2 }, files: 1, fields: ["Bay 4"], cover: "/api/planka/files/531?thumbnail=outside-360.png" });
	assert.deepEqual(board.fieldGroups.map((group) => group.name), ["Van"]);
	assert.deepEqual([board.archiveId, board.trashId, board.lists.length], [support.archive, support.trash, 2]);
});

test("changes reach Planka in its own words, with nothing it was not meant to get", async (t) => {
	const { planka, support, call, add, id } = await withCard(t);
	const patch = async (fields) => { planka.changes.length = 0; return [(await call("ann", "PATCH", `cards/${id}`, fields)).status, planka.changes[0]?.body]; };
	assert.deepEqual(await patch({ name: " Van ", description: " ", isDueDone: true, coverId: null, creatorUserId: "1", isClosed: true }), [200, { name: "Van", description: null, isDueCompleted: true, coverAttachmentId: null }]);
	await add("Second");
	const last = planka.cards.at(-1).position;
	assert.deepEqual(await patch({ listId: support.todo }), [200, { listId: support.todo, position: last + 65_536 }]);
	assert.deepEqual(await patch({ listId: support.archive, position: null }), [200, { listId: support.archive, position: null }]);
	for (const bad of [{ name: " " }, { listId: "../users" }, { position: -1 }, { dueDate: "tomorrow" }, { stopwatch: { startedAt: null } }, { type: "other" }]) assert.deepEqual(await patch(bad), [400, undefined], JSON.stringify(bad));

	planka.changes.length = 0;
	const field = `cards/${id}/fields/7/8`;
	await call("ann", "PUT", field, { content: " 5 € " });
	await call("ann", "PUT", field, { content: "  " });
	await call("ann", "PATCH", "tasks/9", { done: true, assigneeId: null });
	await call("ann", "POST", `cards/${id}/field-groups`, { sharedId: "6", position: 1 });
	await call("ann", "POST", "task-lists/9/tasks", { linkedCardId: id, position: 1 });
	assert.equal((await call("ann", "POST", "task-lists/9/tasks", { position: 1 })).status, 400);
	assert.deepEqual(planka.changes, [
		{ method: "PATCH", path: `/cards/${id}/custom-field-values/customFieldGroupId:7:customFieldId:8`, body: { content: "5 €" } },
		{ method: "DELETE", path: `/cards/${id}/custom-field-values/customFieldGroupId:7:customFieldId:8`, body: {} },
		{ method: "PATCH", path: "/tasks/9", body: { isCompleted: true, assigneeUserId: null } },
		{ method: "POST", path: `/cards/${id}/custom-field-groups`, body: { baseCustomFieldGroupId: "6", position: 1 } },
		{ method: "POST", path: "/task-lists/9/tasks", body: { linkedCardId: id, position: 1 } },
	]);
});

test("an address cannot lead to another part of Planka, and what Planka refuses is said in words", async (t) => {
	const { planka, support, call, id } = await withCard(t);
	const before = planka.requests.length;
	for (const [method, path] of [["GET", "cards/..%2Fusers"], ["DELETE", `cards/${id}/labels/1%2F..%2F..%2F..`], ["PATCH", "tasks/1?x"], ["GET", `cards/${id}/comments?before=1%26x=1`], ["GET", `lists/${support.trash}/cards?before=x`], ["GET", "files/1?thumbnail=../../../api/users"]]) {
		const { status } = await call("ann", method, path, method === "GET" ? undefined : { name: "x" });
		assert.equal(status, path.startsWith("tasks") ? 200 : 404, path);
	}
	assert.deepEqual(planka.requests.slice(before), ["PATCH /tasks/1"]);

	planka.parts.cardLabels.push({ cardId: id, labelId: "5" });
	assert.deepEqual(await call("ann", "PUT", `cards/${id}/labels/5`), { status: 409, data: { error: "Planka: Label already in card" } });
	await call("ben", "GET", "boards");
	assert.equal((await call("ben", "GET", `cards/${id}`)).status, 404);
	assert.equal((await call("ben", "PATCH", `cards/${id}`, { name: "x" })).status, 404);
});

test("uploaded files show only when they cannot run script", async (t) => {
	const { planka, raw } = await withCard(t);
	const show = async (type, query = "") => {
		planka.files.set("/attachments/7/download/file", type);
		const { headers } = await raw("ann", `files/7${query}`);
		assert.equal(headers.get("X-Content-Type-Options"), "nosniff");
		assert.ok(type === "application/pdf" || headers.get("Content-Security-Policy").includes("sandbox"));
		return `${headers.get("Content-Disposition")} ${headers.get("Content-Type")}`;
	};
	for (const type of ["text/html", "image/svg+xml", "application/xhtml+xml", "text/xml", "image/png, text/html", "text/javascript"]) assert.equal(await show(type), "attachment application/octet-stream", type);
	for (const type of ["image/png", "application/pdf", "text/plain"]) assert.equal(await show(type), `inline ${type}`);
	assert.equal(await show("image/png", "?download=1"), "attachment application/octet-stream");
});

test("an upload is passed on once, also when the person's key has to be made again first", async (t) => {
	const { planka, accounts, raw, id } = await withCard(t);
	const form = new FormData();
	form.set("type", "file");
	form.set("name", "plan.txt");
	form.set("file", new Blob(["the plan"]), "plan.txt");
	const encoded = new Response(form);
	const body = new Uint8Array(await encoded.arrayBuffer());
	const upload = (headers = {}) => raw("ann", `cards/${id}/files`, { method: "POST", headers: { "Content-Type": encoded.headers.get("Content-Type"), "Content-Length": String(body.length), ...headers }, body });
	accounts.ann.key = null;
	planka.changes.length = 0;
	assert.equal((await upload()).status, 200);
	assert.equal(planka.changes.length, 1);
	assert.match(planka.changes[0].body.form, /name="type"[^]*name="name"[^]*the plan/);
	assert.equal((await upload({ "Content-Type": "application/json" })).status, 400);
	assert.equal(planka.changes.length, 1);
});

test("comments, history and the archive come in parts, newest first", async (t) => {
	const { planka, accounts, support, call, add, id } = await withCard(t);
	const at = "2026-12-02T10:00:00.000Z";
	planka.parts.comments.push(...Array.from({ length: 51 }, (_, index) => ({ id: String(900 - index), cardId: id, userId: index ? accounts.ann.id : null, text: `Note ${index}`, createdAt: at, updatedAt: null })));
	const first = (await call("ann", "GET", `cards/${id}/comments`)).data;
	assert.deepEqual([first.items.length, first.items[0].userName, first.items[1].userName, first.next], [50, null, "Ann", "851"]);
	assert.deepEqual((await call("ann", "GET", `cards/${id}/comments?before=${first.next}`)).data, { items: [{ id: "850", userId: accounts.ann.id, userName: "Ann", text: "Note 50", at, isEdited: false }], next: null });

	const user = (who) => ({ user: { id: accounts[who].id, name: accounts[who].name } });
	planka.parts.actions.push(
		{ id: "4", cardId: id, userId: accounts.ann.id, createdAt: at, type: "aLaterPlankaKnowsMore", data: {} },
		{ id: "3", cardId: id, userId: accounts.ann.id, createdAt: at, type: "addMemberToCard", data: user("ben") },
		{ id: "2", cardId: id, userId: accounts.ann.id, createdAt: at, type: "addMemberToCard", data: user("ann") },
	);
	assert.deepEqual((await call("ann", "GET", `cards/${id}/history`)).data.items.map((entry) => [entry.type, entry.member]), [["added", "Ben"], ["joined", undefined]]);

	for (let index = 0; index < 51; index++) planka.cards.push({ ...planka.cards[0], id: String(2000 + index), listId: support.archive, position: null });
	const stored = (await call("ann", "GET", `lists/${support.archive}/cards`)).data;
	assert.deepEqual([stored.cards.length, stored.cards[0].id], [50, "2050"]);
	assert.deepEqual((await call("ann", "GET", `lists/${support.archive}/cards?before=${stored.next}`)).data.cards.map((card) => card.id), ["2000"]);
	assert.ok(await add("still works"));
});

test("who may only read a board still comments when Planka lets them, and changes nothing", async (t) => {
	const { planka, readOnly, call } = await withCard(t);
	const board = (await call("ann", "GET", `boards/${readOnly.id}`)).data;
	assert.deepEqual([board.canEdit, board.canComment], [false, true]);
	planka.cards.push({ ...planka.cards[0], id: "777", listId: readOnly.todo });
	assert.deepEqual(await call("ann", "PATCH", "cards/777", { name: "x" }), { status: 403, data: { error: "Your Planka account may not do that" } });
});

test("names after an @ become mentions, also with spaces and next to each other", () => {
	const members = [{ id: "1", name: "Eva", username: null }, { id: "2", name: "Eva Berg", username: null }, { id: "3", name: "Vik", username: "vik.v" }];
	const cases = {
		"@eva berg and @Eva": "@[Eva Berg](2) and @[Eva](1)",
		"(@vik.v,@Eva)": "(@[vik.v](3),@[Eva](1))",
		"@Evangeline, mail eva@eva.example": "@Evangeline, mail eva@eva.example",
		"@[Eva](1) stays": "@[Eva](1) stays",
	};
	for (const [text, wanted] of Object.entries(cases)) assert.equal(app.mentionsToPlanka(text, members), wanted);
	assert.equal(app.mentionsToPlanka("@eva", []), "@eva");
});

test("a moved item lands between its new neighbours, in its list and in another", () => {
	const items = [10, 20, 30].map((position) => ({ id: `i${position}`, position }));
	const order = (moved) => moved.map((item) => item.id).join(" ");
	const down = app.moveBefore(items, items[0], "i30");
	assert.equal(order(down), "i20 i10 i30");
	assert.equal(down[1].position, 25);
	assert.equal(order(app.moveBefore(items, items[2], "i10")), "i30 i10 i20");
	assert.ok(app.moveBefore(items, items[0], null).at(-1).position > 30);
	const board = { lists: [{ id: "a", cards: items }, { id: "b", cards: [] }] };
	const moved = app.moveOnBoard(board, "i20", "b", null);
	assert.deepEqual(moved.board.lists.map((list) => order(list.cards)), ["i10 i30", "i20"]);
	assert.equal(app.moveOnBoard(board, "gone", "b", null), null);
});

test("the text of every label can be read on its colour", () => {
	const light = (hex) => { const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
	for (const name of app.LABEL_COLORS) {
		const { backgroundColor, color } = app.labelStyle(name);
		const [high, low] = [light(backgroundColor), light(color)].sort((a, b) => b - a);
		assert.ok((high + 0.05) / (low + 0.05) >= 4.1, `${name} ${((high + 0.05) / (low + 0.05)).toFixed(2)}`);
	}
});

test("deleting an account or disconnecting removes the keys made here, and only those", async (t) => {
	const { env, sqlite, planka, accounts, call, change, adminKey } = await setup(t);
	for (const who of ["ann", "ben", "boss"]) await call(who, "GET", "boards");
	await app.emitAccountEvent(env, "user.deleted", { userId: "ann" });
	assert.equal(accounts.ann.key, null);
	const newer = planka.makeKey(accounts.ben);
	assert.deepEqual((await change("boss", "DELETE", "connection")).data, { keysLeft: 0 });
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

test("a disconnection that Planka does not hear of says how many keys are left there", async (t) => {
	const { sqlite, accounts, call, change } = await setup(t);
	for (const who of ["ann", "ben"]) await call(who, "GET", "boards");
	accounts.boss.key = null;
	assert.deepEqual((await change("boss", "DELETE", "connection")).data, { keysLeft: 2 });
	assert.equal(sqlite.prepare("SELECT count(*) AS n FROM plugin_records").get().n, 0);
});

test("index.ts loads without the Workers runtime, as Mailflare's tests and scripts load it", async () => {
	const root = join(import.meta.dirname, "../../..");
	await assert.doesNotReject(build({ entryPoints: [join(import.meta.dirname, "../src/index.ts")], bundle: true, write: false, platform: "node", format: "esm", logLevel: "silent", alias: { "@": join(root, "src") } }));
});

test("without an encryption variable the app is off", async (t) => {
	const { call, connect } = await setup(t, { variables: {}, connected: false });
	assert.equal((await call("boss", "GET", "admin")).status, 404);
	assert.equal((await connect()).status, 404);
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
