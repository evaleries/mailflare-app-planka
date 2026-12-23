"use client";

import { Field, Select } from "@mailflare/plugin-sdk/ui";
import type { Board, BoardSummary } from "../types";
import { usePlanka } from "./api";
import { useStrings } from "./use-strings";

type Wanted = { boardId?: string | null; listId?: string | null };

/**
 * A board this person can add to, and one of its lists. The first of `wanted` that still exists is chosen until they pick another.
 */
export function usePlace(wanted: (Wanted | null)[]) {
	const boards = usePlanka<BoardSummary[]>("boards");
	const editable = boards.data?.filter((entry) => entry.canEdit) ?? [];
	const boardId = wanted.find((place) => editable.some((entry) => entry.id === place?.boardId))?.boardId ?? editable[0]?.id ?? "";
	const board = usePlanka<Board>(`boards/${boardId}`, { enabled: !!boardId });
	const lists = board.data?.lists ?? [];
	const listId = wanted.find((place) => lists.some((entry) => entry.id === place?.listId))?.listId ?? lists[0]?.id ?? "";
	return { boards, editable, board, lists, boardId, listId };
}

export function PlaceFields({ place: { editable, lists, boardId, listId }, onChange }: { place: ReturnType<typeof usePlace>; onChange: (place: { boardId: string; listId: string | null }) => void }) {
	const t = useStrings();
	return (
		<div className="grid gap-4 sm:grid-cols-[3fr_2fr]">
			<Field label={t("board")} htmlFor="planka-board">
				<Select id="planka-board" containerClassName="w-full" className="h-9 text-sm" value={boardId} onChange={(event) => onChange({ boardId: event.target.value, listId: null })}>
					{editable.map((entry) => <option key={entry.id} value={entry.id}>{`${entry.project} / ${entry.name}`}</option>)}
				</Select>
			</Field>
			<Field label={t("list")} htmlFor="planka-list">
				<Select id="planka-list" containerClassName="w-full" className="h-9 text-sm" value={listId} disabled={!lists.length} onChange={(event) => onChange({ boardId, listId: event.target.value })}>
					{lists.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
				</Select>
			</Field>
		</div>
	);
}
