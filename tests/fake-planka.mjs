export const PLANKA = "https://planka.example.com";

/** A Planka server in memory, with the rules the app relies on: one key per account, and boards only their members can open. */
export function fakePlanka() {
	let last = 0;
	const id = () => String(++last);
	const users = [];
	const boards = [];
	const lists = [];
	const cards = [];
	const requests = [];
	/** Every change as it arrived, to check what is asked of Planka. */
	const changes = [];
	const files = new Map();
	const parts = { labels: [], cardMemberships: [], cardLabels: [], taskLists: [], tasks: [], attachments: [], customFieldGroups: [], customFields: [], customFieldValues: [], comments: [], actions: [], notifications: [] };
	const project = { id: id(), name: "Work" };
	const shared = { groups: [], fields: [] };

	const makeKey = (user) => (user.key = `prefix${id()}_secret${id()}`);
	const addUser = (name, email, role = "boardUser") => {
		const user = { id: id(), name, email, username: null, role, isDeactivated: false, key: null };
		users.push(user);
		return user;
	};
	const addBoard = (name, members) => {
		const board = { id: id(), projectId: project.id, name, position: last, defaultCardType: "project", members };
		boards.push(board);
		const [todo, done, archive, trash] = [["To do", "active"], ["Done", "closed"], [null, "archive"], [null, "trash"]].map(([listName, type], index) => ({ id: id(), boardId: board.id, name: listName, type, position: index + 1 }));
		lists.push(todo, done, archive, trash);
		return { id: board.id, todo: todo.id, done: done.id, archive: archive.id, trash: trash.id };
	};

	const showUser = ({ key, ...user }) => ({ ...user, apiKeyPrefix: key ? key.split("_")[0] : null });
	const showCard = (card) => {
		const list = lists.find((entry) => entry.id === card.listId);
		return { ...card, boardId: list.boardId, isClosed: list.type === "closed" };
	};
	const partsOf = (ids) => {
		const taskLists = parts.taskLists.filter((list) => ids.includes(list.cardId));
		const own = (rows) => rows.filter((row) => ids.includes(row.cardId));
		return { ...parts, taskLists, tasks: parts.tasks.filter((task) => taskLists.some((list) => list.id === task.taskListId)), cardMemberships: own(parts.cardMemberships), cardLabels: own(parts.cardLabels), attachments: own(parts.attachments), customFieldValues: own(parts.customFieldValues), users: users.map(showUser) };
	};
	const page = (items, before) => items.filter((item) => !before || Number(item.id) < Number(before)).slice(0, 50);
	const reply = (body) => Response.json(body);
	const refuse = (status, message) => Response.json({ code: "E_REFUSED", message }, { status });

	async function handle(address, init) {
		const { pathname, searchParams } = new URL(address);
		const path = pathname.replace(/^\/api/, "");
		const { method = "GET" } = init;
		const headers = new Headers(init.headers);
		requests.push(`${method} ${path}`);
		// A request that is refused has been sent all the same, and a stream can be sent only once.
		const sent = init.body ? await new Response(init.body).text() : "";
		const me = users.find((user) => user.key && !user.isDeactivated && user.key === headers.get("X-Api-Key"));
		if (!me) return refuse(401);
		if (path.startsWith("/attachments/") && path.includes("/download/")) return files.has(path) ? new Response("content", { headers: { "Content-Type": files.get(path) } }) : refuse(404);
		const isForm = headers.get("Content-Type")?.startsWith("multipart/");
		// As the real one: without its length a file cannot be stored.
		if (isForm && Number(headers.get("Content-Length")) !== Buffer.byteLength(sent)) return refuse(500);
		const body = isForm ? { form: sent } : sent ? JSON.parse(sent) : {};
		const [, kind, target, action] = path.split("/");
		const role = (boardId) => boards.find((board) => board.id === boardId)?.members[me.id];
		const boardOfList = (listId) => lists.find((list) => list.id === listId)?.boardId;

		if (path === "/users/me") return reply({ item: showUser(me) });
		if (path === "/notifications") return reply({ items: parts.notifications });
		if (kind === "users") {
			if (me.role !== "admin") return refuse(403);
			if (!target) return reply({ items: users.map(showUser) });
			const user = users.find((entry) => entry.id === target);
			if (action === "api-key") return reply({ item: showUser(user), included: { apiKey: makeKey(user) } });
			if (method === "PATCH" && body.apiKey === null) user.key = null;
			return reply({ item: showUser(user) });
		}
		if (path === "/projects") {
			const mine = boards.filter((board) => role(board.id));
			return reply({ items: mine.length ? [project] : [], included: { boards: mine, boardMemberships: mine.map((board) => ({ boardId: board.id, role: role(board.id) })), projectManagers: users.filter((user) => user.role === "admin").map((user) => ({ projectId: project.id, userId: user.id })), baseCustomFieldGroups: shared.groups.map((group) => ({ ...group, projectId: project.id })), customFields: shared.fields } });
		}
		if (kind === "boards") {
			const board = boards.find((entry) => entry.id === target);
			if (!board || !role(target)) return refuse(404);
			const memberships = Object.entries(board.members).map(([userId, memberRole]) => ({ userId, role: memberRole, canComment: memberRole === "viewer" ? true : null }));
			const own = lists.filter((list) => list.boardId === target);
			const shown = cards.filter((card) => own.some((list) => list.id === card.listId && (list.type === "active" || list.type === "closed")));
			return reply({ item: board, included: { ...partsOf(shown.map((card) => card.id)), boardMemberships: memberships, lists: own, cards: shown.map(showCard) } });
		}
		if (kind === "lists" && action === "cards" && method === "GET") {
			if (!role(boardOfList(target))) return refuse(404);
			const stored = page(cards.filter((card) => card.listId === target).sort((a, b) => Number(b.id) - Number(a.id)), searchParams.get("before[id]"));
			return reply({ items: stored.map(showCard), included: partsOf(stored.map((card) => card.id)) });
		}
		if (kind === "lists" && action === "cards") {
			if (role(boardOfList(target)) !== "editor") return refuse(role(boardOfList(target)) ? 403 : 404);
			const card = { id: id(), listId: target, prevListId: null, type: "project", name: body.name, description: body.description, position: body.position, dueDate: body.dueDate ?? null, isDueCompleted: null, stopwatch: null, coverAttachmentId: null, commentsTotal: 0, creatorUserId: me.id, createdAt: "2026-12-01T10:00:00.000Z", listChangedAt: "2026-12-01T10:00:00.000Z" };
			cards.push(card);
			return reply({ item: showCard(card) });
		}
		if (kind === "lists") {
			const list = lists.find((entry) => entry.id === target);
			return list && (list.type === "active" || list.type === "closed") && role(list.boardId) ? reply({ item: list }) : refuse(404);
		}
		const card = kind === "cards" && cards.find((entry) => entry.id === target);
		if (kind === "cards" && (!card || !role(boardOfList(card.listId)))) return refuse(404);
		if (method === "GET" && (action === "comments" || action === "actions")) return reply({ items: page(parts[action].filter((entry) => entry.cardId === target), searchParams.get("beforeId")), included: { users: users.map(showUser) } });
		if (method === "GET") return card ? reply({ item: { ...showCard(card), isSubscribed: false }, included: partsOf([target]) }) : refuse(404);
		if (card && role(boardOfList(card.listId)) !== "editor") return refuse(403);
		if (action === "card-labels" && parts.cardLabels.some((row) => row.cardId === target && row.labelId === body.labelId)) return refuse(409, "Label already in card");
		changes.push({ method, path, body });
		if (method === "PATCH" && card && !action) Object.assign(card, body);
		return reply({ item: { id: "1" } });
	}

	return { addUser, addBoard, makeKey, handle, cards, requests, changes, files, parts, shared };
}
