export type BoardSummary = { id: string; name: string; project: string; canEdit: boolean };

export type BoardCard = {
	id: string;
	name: string;
	url: string;
	dueDate: string | null;
	/** Finished: its due date is ticked off, or it is in a closed list. */
	done: boolean;
	labels: string[];
	members: string[];
	mine: boolean;
	tasks: { done: number; total: number } | null;
	comments: number;
};

export type Board = {
	id: string;
	name: string;
	url: string;
	canEdit: boolean;
	/** `more`: cards of the list that are not included. */
	lists: { id: string; name: string; cards: BoardCard[]; more: number }[];
};

/** A card shown on the email it was made from. `list` is null once it is archived. */
export type LinkedCard = { id: string; name: string; url: string; list: string | null; dueDate: string | null; done: boolean };

export type { CardDraft, PersonState } from "./server/types";
import type { PersonState } from "./server/types";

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
