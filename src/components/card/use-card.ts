import { createContext, useContext } from "react";
import type { Board, BoardSummary, Card } from "../../types";
import type { Change } from "../api";

export type NameQuestion = { title: string; label: string; initial?: string; maxLength?: number; onSave: (name: string) => void };

/** What every part of the card window works with. */
export type CardContextValue = {
	card: Card;
	board: Board;
	/** The board's entry in the list of boards; missing until that is loaded. */
	summary: BoardSummary | undefined;
	/** The card is in the archive or the trash, where nobody can change it. */
	isStored: boolean;
	canEdit: boolean;
	change: (change: Change<Card>) => void;
	/** Changes fields of the card itself. A `listId` without `position` is the end of that list. */
	update: (fields: Partial<Card> & { position?: number | null }, onDone?: () => void) => void;
	/** Shows another card in this window. */
	openCard: (cardId: string) => void;
	/** Asks for a name in a small dialog. */
	askName: (question: NameQuestion) => void;
	upload: (files: File[]) => void;
	/** Names of the files on their way. */
	uploading: string[];
};

export const CardContext = createContext<CardContextValue | null>(null);
export const useCard = () => useContext(CardContext)!;
