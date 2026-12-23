/** What Planka 2 answers, as far as it is used here. */
import type { CardType, Stopwatch } from "../types";

export type RawUser = { id: string; name: string; username: string | null };
export type RawList = { id: string; type: "active" | "closed" | "archive" | "trash"; name: string | null; position: number | null };

export type RawCard = {
	id: string;
	boardId: string;
	listId: string;
	prevListId: string | null;
	creatorUserId: string | null;
	coverAttachmentId: string | null;
	type: CardType;
	/** Null in the archive and the trash, which are ordered by `listChangedAt`. */
	position: number | null;
	name: string;
	description: string | null;
	dueDate: string | null;
	isDueCompleted: boolean | null;
	stopwatch: Stopwatch | null;
	isClosed: boolean;
	commentsTotal: number;
	createdAt: string;
	listChangedAt: string;
};

type RawTaskList = { id: string; cardId: string; name: string; position: number; showOnFrontOfCard: boolean; hideCompletedTasks: boolean };
type RawTask = { id: string; taskListId: string; name: string; position: number; isCompleted: boolean; assigneeUserId: string | null; linkedCardId: string | null };

export type RawFile = {
	id: string;
	cardId: string;
	type: "file" | "link";
	name: string;
	createdAt: string;
	data: { url: string; size?: number; mimeType?: string | null; thumbnailUrls?: { outside360: string; outside720: string } | null };
};

/** `name` is null for a group taken from the project: name and fields are then those of the base group. */
export type RawFieldGroup = { id: string; boardId: string | null; cardId: string | null; baseCustomFieldGroupId: string | null; name: string | null; position: number };
export type RawField = { id: string; customFieldGroupId: string | null; baseCustomFieldGroupId: string | null; name: string; position: number; showOnFrontOfCard: boolean };

/** What comes with one or more cards. */
export type RawCardParts = {
	cardMemberships: { cardId: string; userId: string }[];
	cardLabels: { cardId: string; labelId: string }[];
	taskLists: RawTaskList[];
	tasks: RawTask[];
	attachments: RawFile[];
	customFieldGroups: RawFieldGroup[];
	customFields: RawField[];
	customFieldValues: { cardId: string; customFieldGroupId: string; customFieldId: string; content: string }[];
	users: RawUser[];
};

export type RawBoard = {
	item: { id: string; name: string; defaultCardType: CardType; limitCardTypesToDefaultOne: boolean };
	included: RawCardParts & {
		boardMemberships: { userId: string; role: string; canComment: boolean | null }[];
		labels: { id: string; name: string | null; color: string; position: number }[];
		lists: RawList[];
		cards: RawCard[];
	};
};

export type RawProjects = {
	items: { id: string; name: string }[];
	included: {
		boards: { id: string; projectId: string; name: string; position: number }[];
		boardMemberships: { boardId: string; role: string }[];
		projectManagers: { projectId: string; userId: string }[];
		baseCustomFieldGroups: { id: string; projectId: string; name: string }[];
		customFields: RawField[];
	};
};

export type RawComments = { items: { id: string; userId: string | null; text: string; createdAt: string; updatedAt: string | null }[]; included: { users: RawUser[] } };

type RawPlace = Pick<RawList, "name" | "type">;
type RawAction = { id: string; userId: string | null; createdAt: string } & (
	| { type: "createCard"; data: { list: RawPlace } }
	| { type: "moveCard"; data: { fromList: RawPlace; toList: RawPlace } }
	| { type: "addMemberToCard" | "removeMemberFromCard"; data: { user: { id: string; name: string } } }
	| { type: "completeTask" | "uncompleteTask"; data: { task: { name: string } } }
);
export type RawActions = { items: RawAction[]; included: { users: RawUser[] } };
