import type { Board, BoardCard, BoardSummary, FieldGroup, StoredCards } from "../types";
import { presentFile } from "./files";
import { plankaRequest, Problem } from "./planka";
import type { RawBoard, RawCard, RawCardParts, RawField, RawFieldGroup, RawList, RawProjects } from "./planka-types";
import type { Access } from "./types";

const POSITION_GAP = 65_536;
/** A "Done" list can hold thousands of cards; the rest is one click away in Planka. */
const MAX_CARDS_PER_LIST = 100;
/** Planka gives the archive and the trash in parts of this size. */
const STORED_PAGE = 50;

const loadBoard = (access: Access, boardId: string) => plankaRequest<RawBoard>(access, "GET", `/boards/${boardId}`);
const loadProjects = (access: Access) => plankaRequest<RawProjects>(access, "GET", "/projects");
export const cardUrl = (access: Access, cardId: string) => `${access.url}/cards/${cardId}`;
export const byPosition = (a: { position: number | null }, b: { position: number | null }) => (a.position ?? 0) - (b.position ?? 0);
/** The columns of a board. The archive and the trash are lists too, but not places to work in. */
const isColumn = (list: RawList) => list.type === "active" || list.type === "closed";

/** Every board this person can open, by project. */
export async function listBoards(access: Access): Promise<BoardSummary[]> {
	const { items, included } = await loadProjects(access);
	const editable = new Set(included.boardMemberships.filter((membership) => membership.role === "editor").map((membership) => membership.boardId));
	return items
		.toSorted((a, b) => a.name.localeCompare(b.name))
		.flatMap((project) => included.boards.filter((board) => board.projectId === project.id).sort(byPosition).map((board) => ({
			id: board.id,
			name: board.name,
			project: project.name,
			canEdit: editable.has(board.id),
			isManager: included.projectManagers.some((manager) => manager.projectId === project.id && manager.userId === access.plankaUserId),
			sharedFields: included.baseCustomFieldGroups.filter((group) => group.projectId === project.id).map(({ id, name }) => ({ id, name })),
		})));
}

/** Groups with their fields. What a group takes from the project is only in the list of projects. */
export async function readFieldGroups(access: Access, groups: RawFieldGroup[], fields: RawField[]): Promise<FieldGroup[]> {
	const shared = groups.some((group) => group.baseCustomFieldGroupId) ? (await loadProjects(access)).included : null;
	return groups.toSorted(byPosition).map((group) => {
		const base = shared?.baseCustomFieldGroups.find((entry) => entry.id === group.baseCustomFieldGroupId);
		const own = base ? shared!.customFields.filter((field) => field.baseCustomFieldGroupId === base.id) : fields.filter((field) => field.customFieldGroupId === group.id);
		return {
			id: group.id,
			name: group.name ?? base?.name ?? "",
			isShared: !!group.baseCustomFieldGroupId,
			position: group.position,
			fields: own.toSorted(byPosition).map((field) => ({ id: field.id, name: field.name, position: field.position, onFront: field.showOnFrontOfCard })),
		};
	});
}

/** Makes cards from what Planka sends: one row per member, label, task and so on, for all cards together. */
function cardPresenter(access: Access, parts: RawCardParts, fieldGroups: FieldGroup[]): (card: RawCard) => BoardCard {
	const members = Map.groupBy(parts.cardMemberships, (row) => row.cardId);
	const labels = Map.groupBy(parts.cardLabels, (row) => row.cardId);
	const files = Map.groupBy(parts.attachments, (row) => row.cardId);
	const cardOfTaskList = new Map(parts.taskLists.map((list) => [list.id, list.cardId]));
	const tasks = Map.groupBy(parts.tasks, (task) => cardOfTaskList.get(task.taskListId) ?? "");
	const onFront = new Set(fieldGroups.flatMap((group) => group.fields.filter((field) => field.onFront).map((field) => `${group.id}:${field.id}`)));
	const values = Map.groupBy(parts.customFieldValues.filter((value) => onFront.has(`${value.customFieldGroupId}:${value.customFieldId}`)), (value) => value.cardId);
	return (card) => {
		const cardTasks = tasks.get(card.id) ?? [];
		const memberIds = (members.get(card.id) ?? []).map((row) => row.userId);
		const cardFiles = files.get(card.id) ?? [];
		const cover = cardFiles.find((file) => file.id === card.coverAttachmentId);
		const presented = cover && presentFile(cover);
		return {
			id: card.id,
			name: card.name,
			url: cardUrl(access, card.id),
			position: card.position,
			dueDate: card.dueDate,
			done: card.isClosed || card.isDueCompleted === true,
			labels: (labels.get(card.id) ?? []).map((row) => row.labelId),
			members: memberIds,
			mine: memberIds.includes(access.plankaUserId),
			tasks: cardTasks.length ? { done: cardTasks.filter((task) => task.isCompleted).length, total: cardTasks.length } : null,
			comments: card.commentsTotal,
			files: cardFiles.length,
			hasDescription: !!card.description,
			stopwatch: card.stopwatch,
			cover: presented?.type === "file" ? presented.thumbnail : null,
			fields: (values.get(card.id) ?? []).map((value) => value.content),
		};
	};
}

/** How much this person has not read yet, by card: comments, mentions and moves that Planka's bell shows. */
export async function readUnread(access: Access): Promise<Record<string, number>> {
	const { items } = await plankaRequest<{ items: { cardId: string | null }[] }>(access, "GET", "/notifications");
	return Object.fromEntries([...Map.groupBy(items, (item) => item.cardId ?? "")].map(([cardId, own]) => [cardId, own.length]));
}

export type BoardContent = Omit<Board, "unread">;

export async function readBoard(access: Access, boardId: string): Promise<BoardContent> {
	const { item, included } = await loadBoard(access, boardId);
	const membership = included.boardMemberships.find((entry) => entry.userId === access.plankaUserId);
	const canEdit = membership?.role === "editor";
	const fieldGroups = await readFieldGroups(access, included.customFieldGroups, included.customFields);
	const onBoard = new Set(included.customFieldGroups.filter((group) => group.boardId).map((group) => group.id));
	const members = new Set(included.boardMemberships.map((entry) => entry.userId));
	const cards = Map.groupBy(included.cards, (card) => card.listId);
	const present = cardPresenter(access, included, fieldGroups);
	return {
		id: item.id,
		name: item.name,
		url: `${access.url}/boards/${item.id}`,
		userId: access.plankaUserId,
		canEdit,
		canComment: canEdit || membership?.canComment === true,
		hasOneType: item.limitCardTypesToDefaultOne,
		lists: included.lists.filter(isColumn).sort(byPosition).map((list) => {
			const all = (cards.get(list.id) ?? []).sort(byPosition);
			return { id: list.id, name: list.name ?? "", cards: all.slice(0, MAX_CARDS_PER_LIST).map(present), more: Math.max(all.length - MAX_CARDS_PER_LIST, 0) };
		}),
		archiveId: included.lists.find((list) => list.type === "archive")!.id,
		trashId: included.lists.find((list) => list.type === "trash")!.id,
		labels: included.labels.toSorted(byPosition).map(({ id, name, color, position }) => ({ id, name, color, position })),
		members: included.users.filter((user) => members.has(user.id)).map(({ id, name, username }) => ({ id, name, username })).sort((a, b) => a.name.localeCompare(b.name)),
		fieldGroups: fieldGroups.filter((group) => onBoard.has(group.id)),
	};
}

/** Cards of the archive or the trash, newest first. `before` is the `next` of the part above. */
export async function readStoredCards(access: Access, listId: string, { before, search }: { before: string | null; search: string }): Promise<StoredCards> {
	const query = new URLSearchParams();
	if (search) query.set("search", search);
	if (before) {
		const [listChangedAt, id] = before.split("_");
		query.set("before[listChangedAt]", listChangedAt);
		query.set("before[id]", id);
	}
	const { items, included } = await plankaRequest<{ items: RawCard[]; included: RawCardParts }>(access, "GET", `/lists/${listId}/cards?${query}`);
	const last = items.at(-1);
	return { cards: items.map(cardPresenter(access, included, [])), next: last && items.length === STORED_PAGE ? `${last.listChangedAt}_${last.id}` : null };
}

/** The board and the end of one of its lists, where new and moved cards go (as in Planka itself). */
export async function endOfList(access: Access, boardId: string, listId: string) {
	const { item, included } = await loadBoard(access, boardId);
	const list = included.lists.find((entry) => entry.id === listId && isColumn(entry));
	if (!list) throw new Problem("This list is not on the board any more. Reload and choose another.", 409);
	const last = Math.max(0, ...included.cards.filter((card) => card.listId === listId).map((card) => card.position ?? 0));
	return { cardType: item.defaultCardType, position: last + POSITION_GAP };
}

export type FoundCard = { name: string; url: string; board: string; list: string; dueDate: string | null; done: boolean; members: string[]; labels: string[] };

/** Cards that match every given condition, over the given boards. */
export function matchCards(boards: BoardContent[], { query, mine, dueBefore }: { query?: string; mine?: boolean; dueBefore?: string }): FoundCard[] {
	const words = (query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
	const before = dueBefore ? Date.parse(dueBefore) : null;
	return boards.flatMap((board) => {
		const labels = new Map(board.labels.map((label) => [label.id, label.name]));
		const members = new Map(board.members.map((member) => [member.id, member.name]));
		return board.lists.flatMap((list) => list.cards.flatMap((card) => {
			const found = {
				name: card.name, url: card.url, board: board.name, list: list.name, dueDate: card.dueDate, done: card.done,
				members: card.members.flatMap((id) => members.get(id) ?? []), labels: card.labels.flatMap((id) => labels.get(id) ?? []),
			};
			const text = [card.name, list.name, ...found.labels, ...found.members].join(" ").toLowerCase();
			return words.every((word) => text.includes(word)) && (!mine || card.mine) && (before === null || (!card.done && !!card.dueDate && Date.parse(card.dueDate) <= before)) ? [found] : [];
		}));
	});
}
