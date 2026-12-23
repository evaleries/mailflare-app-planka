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
	const project = { id: id(), name: "Work" };

	const makeKey = (user) => (user.key = `prefix${id()}_secret${id()}`);
	const addUser = (name, email, role = "boardUser") => {
		const user = { id: id(), name, email, username: null, role, isDeactivated: false, key: null };
		users.push(user);
		return user;
	};
	const addBoard = (name, members) => {
		const board = { id: id(), projectId: project.id, name, position: last, defaultCardType: "project", members };
		boards.push(board);
		const [todo, done, trash] = [["To do", "active"], ["Done", "closed"], [null, "trash"]].map(([listName, type], index) => ({ id: id(), boardId: board.id, name: listName, type, position: index + 1 }));
		lists.push(todo, done, trash);
		return { id: board.id, todo: todo.id, done: done.id, trash: trash.id };
	};

	const showUser = ({ key, ...user }) => ({ ...user, apiKeyPrefix: key ? key.split("_")[0] : null });
	const showCard = (card) => ({ ...card, isClosed: lists.find((list) => list.id === card.listId).type === "closed" });
	const reply = (body) => Response.json(body);
	const refuse = (status) => Response.json({ code: "E_REFUSED" }, { status });

	async function handle(address, init) {
		const path = new URL(address).pathname.replace(/^\/api/, "");
		requests.push(`${init.method} ${path}`);
		const me = users.find((user) => user.key && !user.isDeactivated && user.key === init.headers["X-Api-Key"]);
		if (!me) return refuse(401);
		const body = init.body ? JSON.parse(init.body) : {};
		const [, kind, target, action] = path.split("/");
		const role = (boardId) => boards.find((board) => board.id === boardId)?.members[me.id];
		const boardOfList = (listId) => lists.find((list) => list.id === listId)?.boardId;

		if (path === "/users/me") return reply({ item: showUser(me) });
		if (kind === "users") {
			if (me.role !== "admin") return refuse(403);
			if (!target) return reply({ items: users.map(showUser) });
			const user = users.find((entry) => entry.id === target);
			if (action === "api-key") return reply({ item: showUser(user), included: { apiKey: makeKey(user) } });
			if (init.method === "PATCH" && body.apiKey === null) user.key = null;
			return reply({ item: showUser(user) });
		}
		if (path === "/projects") {
			const mine = boards.filter((board) => role(board.id));
			return reply({ items: mine.length ? [project] : [], included: { boards: mine, boardMemberships: mine.map((board) => ({ boardId: board.id, role: role(board.id) })) } });
		}
		if (kind === "boards") {
			const board = boards.find((entry) => entry.id === target);
			if (!board || !role(target)) return refuse(404);
			const memberships = Object.entries(board.members).map(([userId, memberRole]) => ({ userId, role: memberRole }));
			const own = lists.filter((list) => list.boardId === target);
			return reply({ item: board, included: { boardMemberships: memberships, labels: [], lists: own, cards: cards.filter((card) => own.some((list) => list.id === card.listId)).map(showCard), cardMemberships: [], cardLabels: [], taskLists: [], tasks: [], users: users.map(showUser) } });
		}
		if (kind === "lists" && action === "cards") {
			if (role(boardOfList(target)) !== "editor") return refuse(role(boardOfList(target)) ? 403 : 404);
			const card = { id: id(), listId: target, name: body.name, description: body.description, position: body.position, dueDate: body.dueDate ?? null, isDueCompleted: null, commentsTotal: 0, creatorUserId: me.id };
			cards.push(card);
			return reply({ item: showCard(card) });
		}
		if (kind === "lists") {
			const list = lists.find((entry) => entry.id === target);
			return list && list.type !== "trash" && role(list.boardId) ? reply({ item: list }) : refuse(404);
		}
		const card = kind === "cards" && cards.find((entry) => entry.id === target);
		if (!card || !role(boardOfList(card.listId))) return refuse(404);
		if (init.method === "PATCH") {
			if (role(boardOfList(card.listId)) !== "editor") return refuse(403);
			Object.assign(card, body);
		}
		return reply({ item: showCard(card) });
	}

	return { addUser, addBoard, makeKey, handle, cards, requests };
}
