import type { PersonState } from "./server/types";

export type { CardDraft, PersonState } from "./server/types";

/** `story` is a card for texts and pictures: no due date, stopwatch or tasks. */
export type CardType = "project" | "story";
/** `total` seconds, plus the time since `startedAt` while it runs. */
export type Stopwatch = { startedAt: string | null; total: number };
export type Label = { id: string; name: string | null; color: string; position: number };
export type Member = { id: string; name: string; username: string | null };
export type Field = { id: string; name: string; position: number; onFront: boolean };
/** `isShared`: name and fields come from the project, and are changed there. */
export type FieldGroup = { id: string; name: string; isShared: boolean; position: number; fields: Field[] };

export type BoardSummary = {
	id: string;
	name: string;
	project: string;
	canEdit: boolean;
	/** Manages the project, and may delete what others wrote. */
	isManager: boolean;
	/** The project's groups of fields, which can be put on its cards. */
	sharedFields: { id: string; name: string }[];
};

/** A card on the board. `labels` and `members` are ids, `cover` is the address of a small picture. */
export type BoardCard = {
	id: string;
	name: string;
	url: string;
	position: number | null;
	dueDate: string | null;
	/** Finished: its due date is ticked off, or it is in a closed list. */
	done: boolean;
	labels: string[];
	members: string[];
	mine: boolean;
	tasks: { done: number; total: number } | null;
	comments: number;
	files: number;
	hasDescription: boolean;
	stopwatch: Stopwatch | null;
	cover: string | null;
	/** Values of the fields that are shown on the board. */
	fields: string[];
};

export type Board = {
	id: string;
	name: string;
	url: string;
	/** The Planka account that looks at it. */
	userId: string;
	canEdit: boolean;
	canComment: boolean;
	/** All its cards are of one type. */
	hasOneType: boolean;
	/** `more`: cards of the list that are not included. */
	lists: { id: string; name: string; cards: BoardCard[]; more: number }[];
	archiveId: string;
	trashId: string;
	labels: Label[];
	members: Member[];
	/** Fields that every card of the board has. */
	fieldGroups: FieldGroup[];
	/** By card id: what happened there and this person has not read yet. */
	unread: Record<string, number>;
};

/** Cards of the archive or the trash, newest first. `next` asks for the ones after them. */
export type StoredCards = { cards: BoardCard[]; next: string | null };

export type Task = { id: string; name: string; position: number; done: boolean; assigneeId: string | null; linkedCardId: string | null };
export type TaskList = { id: string; name: string; position: number; onFront: boolean; hideDone: boolean; tasks: Task[] };

/** `shows`: how the browser can show it here, if at all. `address` is where Mailflare hands it out. */
export type CardFile = { id: string; name: string; createdAt: string } & (
	| { type: "link"; url: string }
	| { type: "file"; address: string; fileName: string; size: number; shows: "image" | "page" | "audio" | "video" | null; thumbnail: string | null }
);

export type Card = {
	id: string;
	boardId: string;
	listId: string;
	/** Where it was before it was archived or deleted. */
	previousListId: string | null;
	url: string;
	type: CardType;
	name: string;
	description: string;
	dueDate: string | null;
	isDueDone: boolean;
	isClosed: boolean;
	stopwatch: Stopwatch | null;
	isSubscribed: boolean;
	createdAt: string;
	/** Null when the account is gone. */
	creator: string | null;
	coverId: string | null;
	labels: string[];
	members: string[];
	taskLists: TaskList[];
	files: CardFile[];
	/** Fields that only this card has; the board has more. */
	fieldGroups: FieldGroup[];
	/** By `<group id>:<field id>`. */
	fieldValues: Record<string, string>;
};

export type Comment = { id: string; userId: string | null; userName: string | null; text: string; at: string; isEdited: boolean };
export type Comments = { items: Comment[]; next: string | null };

export type Place = { name: string | null; type: "active" | "closed" | "archive" | "trash" };
export type HistoryEntry = { id: string; at: string; userName: string | null } & (
	| { type: "created"; list: Place }
	| { type: "moved"; from: Place; to: Place }
	| { type: "joined" | "left" }
	| { type: "added" | "removed"; member: string }
	| { type: "completed" | "reopened"; task: string }
);
export type History = { items: HistoryEntry[]; next: string | null };

/** A card shown on the email it was made from. `list` is null once it is archived. */
export type LinkedCard = { id: string; boardId: string; name: string; list: string | null; dueDate: string | null; done: boolean };

export type EmailCards = { state: PersonState; cards: LinkedCard[] };

export type NewCard = { boardId: string; listId: string; name: string; description: string; dueDate: string | null; messageId: string | null; includeText: boolean };

export type AdminPerson = { id: string; name: string; email: string; state: PersonState; plankaUserId: string | null };
export type AdminOverview = {
	connection: { url: string; name: string } | null;
	/** Why the lists below are empty although Planka is connected. */
	problem: string | null;
	accounts: { id: string; name: string; email: string }[];
	people: AdminPerson[];
};
