import type { Board, BoardCard, BoardSummary, LinkedCard } from "../types";
import { plankaRequest, Problem } from "./planka";
import type { Access } from "./types";

const POSITION_GAP = 65_536;
/** A "Done" list can hold thousands of cards; the rest is one click away in Planka. */
const MAX_CARDS_PER_LIST = 100;

type RawList = { id: string; type: "active" | "closed" | "archive" | "trash"; name: string | null; position: number | null };
type RawCard = { id: string; listId: string; name: string; description: string | null; position: number | null; dueDate: string | null; isDueCompleted: boolean | null; isClosed: boolean; commentsTotal: number };
type RawBoard = {
	item: { id: string; name: string; defaultCardType: string };
	included: {
		boardMemberships: { userId: string; role: string }[];
		labels: { id: string; name: string | null }[];
		lists: RawList[];
		cards: RawCard[];
		cardMemberships: { cardId: string; userId: string }[];
		cardLabels: { cardId: string; labelId: string }[];
		taskLists: { id: string; cardId: string }[];
		tasks: { taskListId: string; isCompleted: boolean }[];
		users: { id: string; name: string }[];
	};
};

const loadBoard = (access: Access, boardId: string) => plankaRequest<RawBoard>(access, "GET", `/boards/${boardId}`);
const cardUrl = (access: Access, cardId: string) => `${access.url}/cards/${cardId}`;
const byPosition = (a: { position: number | null }, b: { position: number | null }) => (a.position ?? 0) - (b.position ?? 0);
/** The columns of a board. The archive and the trash are lists too, but not places to work in. */
const isColumn = (list: RawList) => list.type === "active" || list.type === "closed";

/** Every board this person can open, by project. */
export async function listBoards(access: Access): Promise<BoardSummary[]> {
	const { items, included } = await plankaRequest<{
		items: { id: string; name: string }[];
		included: { boards: { id: string; projectId: string; name: string; position: number }[]; boardMemberships: { boardId: string; role: string }[] };
	}>(access, "GET", "/projects");
	const editable = new Set(included.boardMemberships.filter((membership) => membership.role === "editor").map((membership) => membership.boardId));
	return items
		.toSorted((a, b) => a.name.localeCompare(b.name))
		.flatMap((project) => included.boards.filter((board) => board.projectId === project.id).sort(byPosition).map((board) => ({ id: board.id, name: board.name, project: project.name, canEdit: editable.has(board.id) })));
}

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
	const groups = new Map<string, T[]>();
	for (const row of rows) groups.set(key(row), [...(groups.get(key(row)) ?? []), row]);
	return groups;
}

export async function readBoard(access: Access, boardId: string): Promise<Board> {
	const { item, included } = await loadBoard(access, boardId);
	const users = new Map(included.users.map((user) => [user.id, user.name]));
	const labels = new Map(included.labels.map((label) => [label.id, label.name]));
	const members = groupBy(included.cardMemberships, (row) => row.cardId);
	const cardLabels = groupBy(included.cardLabels, (row) => row.cardId);
	const cardOfTaskList = new Map(included.taskLists.map((list) => [list.id, list.cardId]));
	const tasks = groupBy(included.tasks, (task) => cardOfTaskList.get(task.taskListId) ?? "");
	const cards = groupBy(included.cards, (card) => card.listId);
	const toCard = (card: RawCard): BoardCard => {
		const cardTasks = tasks.get(card.id) ?? [];
		const people = members.get(card.id) ?? [];
		return {
			id: card.id,
			name: card.name,
			url: cardUrl(access, card.id),
			dueDate: card.dueDate,
			done: card.isClosed || card.isDueCompleted === true,
			labels: (cardLabels.get(card.id) ?? []).flatMap((row) => labels.get(row.labelId) ?? []),
			members: people.flatMap((row) => users.get(row.userId) ?? []),
			mine: people.some((row) => row.userId === access.plankaUserId),
			tasks: cardTasks.length ? { done: cardTasks.filter((task) => task.isCompleted).length, total: cardTasks.length } : null,
			comments: card.commentsTotal,
		};
	};
	return {
		id: item.id,
		name: item.name,
		url: `${access.url}/boards/${item.id}`,
		canEdit: included.boardMemberships.some((membership) => membership.userId === access.plankaUserId && membership.role === "editor"),
		lists: included.lists.filter(isColumn).sort(byPosition).map((list) => {
			const all = (cards.get(list.id) ?? []).sort(byPosition);
			return { id: list.id, name: list.name ?? "", cards: all.slice(0, MAX_CARDS_PER_LIST).map(toCard), more: Math.max(all.length - MAX_CARDS_PER_LIST, 0) };
		}),
	};
}

/** The board and the end of one of its lists, where new and moved cards go (as in Planka itself). */
async function endOfList(access: Access, boardId: string, listId: string) {
	const { item, included } = await loadBoard(access, boardId);
	const list = included.lists.find((entry) => entry.id === listId && isColumn(entry));
	if (!list) throw new Problem("This list is not on the board any more. Reload and choose another.", 409);
	const last = Math.max(0, ...included.cards.filter((card) => card.listId === listId).map((card) => card.position ?? 0));
	return { cardType: item.defaultCardType, position: last + POSITION_GAP };
}

export async function createCard(access: Access, input: { boardId: string; listId: string; name: string; description: string; dueDate: string | null }): Promise<{ id: string; url: string }> {
	const { cardType, position } = await endOfList(access, input.boardId, input.listId);
	const { item } = await plankaRequest<{ item: { id: string } }>(access, "POST", `/lists/${input.listId}/cards`, {
		type: cardType, position, name: input.name, description: input.description || null, ...(input.dueDate ? { dueDate: input.dueDate } : {}),
	});
	return { id: item.id, url: cardUrl(access, item.id) };
}

export async function moveCard(access: Access, cardId: string, target: { boardId: string; listId: string }): Promise<void> {
	const { position } = await endOfList(access, target.boardId, target.listId);
	await plankaRequest(access, "PATCH", `/cards/${cardId}`, { listId: target.listId, position });
}

const orNull = (error: unknown): null => {
	if (error instanceof Problem && error.status === 404) return null;
	throw error;
};

/** A card as this person sees it, or null when it was deleted or is not shared with them. */
export async function readCard(access: Access, cardId: string): Promise<LinkedCard | null> {
	const card = await plankaRequest<{ item: RawCard }>(access, "GET", `/cards/${cardId}`).catch(orNull);
	if (!card) return null;
	// Planka does not open the archive and the trash as lists.
	const list = await plankaRequest<{ item: RawList }>(access, "GET", `/lists/${card.item.listId}`).catch(orNull);
	return { id: cardId, name: card.item.name, url: cardUrl(access, cardId), list: list?.item.name ?? null, dueDate: card.item.dueDate, done: card.item.isClosed || card.item.isDueCompleted === true };
}

export type FoundCard = { name: string; url: string; board: string; list: string; dueDate: string | null; done: boolean; members: string[]; labels: string[] };

/** Cards that match every given condition, over the given boards. */
export function matchCards(boards: Board[], { query, mine, dueBefore }: { query?: string; mine?: boolean; dueBefore?: string }): FoundCard[] {
	const words = (query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
	const before = dueBefore ? Date.parse(dueBefore) : null;
	return boards.flatMap((board) => board.lists.flatMap((list) => list.cards.filter((card) => {
		const text = [card.name, list.name, ...card.labels, ...card.members].join(" ").toLowerCase();
		return words.every((word) => text.includes(word)) && (!mine || card.mine) && (before === null || (!card.done && !!card.dueDate && Date.parse(card.dueDate) <= before));
	}).map((card) => ({ name: card.name, url: card.url, board: board.name, list: list.name, dueDate: card.dueDate, done: card.done, members: card.members, labels: card.labels }))));
}
