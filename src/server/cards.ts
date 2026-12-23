import type { Card, Comments, History, HistoryEntry, LinkedCard } from "../types";
import { byPosition, cardUrl, endOfList, readFieldGroups } from "./boards";
import { presentFile } from "./files";
import { plankaRequest, Problem } from "./planka";
import type { RawAction, RawActions, RawCard, RawCardParts, RawComments, RawList, RawUser } from "./planka-types";
import type { Access } from "./types";

/** Planka gives comments and history in parts of this size, newest first. */
const TALK_PAGE = 50;

const loadCard = (access: Access, cardId: string) => plankaRequest<{ item: RawCard & { isSubscribed: boolean }; included: RawCardParts }>(access, "GET", `/cards/${cardId}`);

/** Everything on one card. Names of labels, members and lists are on its board. */
export async function readCard(access: Access, cardId: string): Promise<Card> {
	const { item, included } = await loadCard(access, cardId);
	const tasks = Map.groupBy(included.tasks, (task) => task.taskListId);
	return {
		id: item.id,
		boardId: item.boardId,
		listId: item.listId,
		previousListId: item.prevListId,
		url: cardUrl(access, item.id),
		type: item.type,
		name: item.name,
		description: item.description ?? "",
		dueDate: item.dueDate,
		isDueDone: item.isDueCompleted === true,
		isClosed: item.isClosed,
		stopwatch: item.stopwatch,
		isSubscribed: item.isSubscribed,
		createdAt: item.createdAt,
		creator: included.users.find((user) => user.id === item.creatorUserId)?.name ?? null,
		coverId: item.coverAttachmentId,
		labels: included.cardLabels.map((row) => row.labelId),
		members: included.cardMemberships.map((row) => row.userId),
		taskLists: included.taskLists.toSorted(byPosition).map((list) => ({
			id: list.id,
			name: list.name,
			position: list.position,
			onFront: list.showOnFrontOfCard,
			hideDone: list.hideCompletedTasks,
			tasks: (tasks.get(list.id) ?? []).sort(byPosition).map((task) => ({ id: task.id, name: task.name, position: task.position, done: task.isCompleted, assigneeId: task.assigneeUserId, linkedCardId: task.linkedCardId })),
		})),
		files: included.attachments.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt)).map(presentFile),
		fieldGroups: await readFieldGroups(access, included.customFieldGroups, included.customFields),
		fieldValues: Object.fromEntries(included.customFieldValues.map((value) => [`${value.customFieldGroupId}:${value.customFieldId}`, value.content])),
	};
}

export async function createCard(access: Access, input: { boardId: string; listId: string; name: string; description: string; dueDate: string | null }): Promise<{ id: string; url: string }> {
	const { cardType, position } = await endOfList(access, input.boardId, input.listId);
	const { item } = await plankaRequest<{ item: { id: string } }>(access, "POST", `/lists/${input.listId}/cards`, {
		type: cardType, position, name: input.name, description: input.description || null, ...(input.dueDate ? { dueDate: input.dueDate } : {}),
	});
	return { id: item.id, url: cardUrl(access, item.id) };
}

/** A change to the card itself, in Planka's own words. A new place without a position is the end of that list. */
export type CardChange = { boardId?: string; listId?: string; position?: number | null; [field: string]: unknown };

export async function changeCard(access: Access, cardId: string, change: CardChange): Promise<void> {
	const place = change.listId && change.position === undefined
		? { position: (await endOfList(access, change.boardId ?? (await loadCard(access, cardId)).item.boardId, change.listId)).position }
		: {};
	await plankaRequest(access, "PATCH", `/cards/${cardId}`, { ...change, ...place });
}

const orNull = (error: unknown): null => {
	if (error instanceof Problem && error.status === 404) return null;
	throw error;
};

/** A card as this person sees it, or null when it was deleted or is not shared with them. */
export async function readLinkedCard(access: Access, cardId: string): Promise<LinkedCard | null> {
	const card = await loadCard(access, cardId).catch(orNull);
	if (!card) return null;
	const { item } = card;
	// Planka does not open the archive and the trash as lists.
	const list = await plankaRequest<{ item: RawList }>(access, "GET", `/lists/${item.listId}`).catch(orNull);
	return { id: cardId, boardId: item.boardId, name: item.name, list: list?.item.name ?? null, dueDate: item.dueDate, done: item.isClosed || item.isDueCompleted === true };
}

const talkPath = (cardId: string, kind: "comments" | "actions", before: string | null) => `/cards/${cardId}/${kind}${before ? `?beforeId=${before}` : ""}`;
const nextOf = (items: { id: string }[]) => (items.length === TALK_PAGE ? items[items.length - 1].id : null);
const nameOf = (users: RawUser[], id: string | null) => users.find((user) => user.id === id)?.name ?? null;

export async function readComments(access: Access, cardId: string, before: string | null): Promise<Comments> {
	const { items, included } = await plankaRequest<RawComments>(access, "GET", talkPath(cardId, "comments", before));
	return {
		items: items.map((comment) => ({ id: comment.id, userId: comment.userId, userName: nameOf(included.users, comment.userId), text: comment.text, at: comment.createdAt, isEdited: !!comment.updatedAt })),
		next: nextOf(items),
	};
}

function toHistoryEntry(action: RawAction, users: RawUser[]): HistoryEntry[] {
	const entry = { id: action.id, at: action.createdAt, userName: nameOf(users, action.userId) };
	switch (action.type) {
		case "createCard": return [{ ...entry, type: "created", list: action.data.list }];
		case "moveCard": return [{ ...entry, type: "moved", from: action.data.fromList, to: action.data.toList }];
		case "addMemberToCard": return [action.data.user.id === action.userId ? { ...entry, type: "joined" } : { ...entry, type: "added", member: action.data.user.name }];
		case "removeMemberFromCard": return [action.data.user.id === action.userId ? { ...entry, type: "left" } : { ...entry, type: "removed", member: action.data.user.name }];
		case "completeTask": return [{ ...entry, type: "completed", task: action.data.task.name }];
		case "uncompleteTask": return [{ ...entry, type: "reopened", task: action.data.task.name }];
		// A later Planka may record more than this one.
		default: return [];
	}
}

export async function readHistory(access: Access, cardId: string, before: string | null): Promise<History> {
	const { items, included } = await plankaRequest<RawActions>(access, "GET", talkPath(cardId, "actions", before));
	return { items: items.flatMap((action) => toHistoryEntry(action, included.users)), next: nextOf(items) };
}
