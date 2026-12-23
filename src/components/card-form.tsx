"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Alert, Button, Checkbox, EmptyState, Field, InfoRow, Input, Select, SkeletonRows, Textarea } from "@mailflare/plugin-sdk/host/design-system";
import type { Board, BoardSummary, NewCard } from "../types";
import { api, retryWhileConnecting } from "./api";
import { dayToIso, isoToDay, readLastPlace, saveLastPlace } from "./card-utils";
import { PlankaProblem } from "./planka-problem";
import { useStrings } from "./use-strings";

export type CardFormProps = {
	/** Prefilled fields. Without a place, the last used board and list are offered. */
	initial?: { name?: string; description?: string; dueDate?: string | null; boardId?: string | null; listId?: string | null };
	/** The email the card is made from. */
	messageId?: string | null;
	onCreated: (card: { id: string; url: string }) => void;
	onCancel?: () => void;
};

/** The one form for a new card: on a board, from an email, and for a card the assistant proposed. */
export function CardForm({ initial = {}, messageId = null, onCreated, onCancel }: CardFormProps) {
	const t = useStrings();
	const queryClient = useQueryClient();
	const [last] = useState(readLastPlace);
	const [name, setName] = useState(initial.name ?? "");
	const [description, setDescription] = useState(initial.description ?? "");
	const [day, setDay] = useState(isoToDay(initial.dueDate ?? null));
	const [includeText, setIncludeText] = useState(!!messageId);
	const [chosenBoard, setChosenBoard] = useState(initial.boardId ?? null);
	const [chosenList, setChosenList] = useState(initial.listId ?? null);

	const boards = useQuery({ queryKey: ["planka", "boards"], queryFn: () => api<BoardSummary[]>("boards"), ...retryWhileConnecting });
	const editable = boards.data?.filter((entry) => entry.canEdit) ?? [];
	const boardId = [chosenBoard, last?.boardId].find((id) => editable.some((entry) => entry.id === id)) ?? editable[0]?.id ?? "";
	const board = useQuery({ queryKey: ["planka", "board", boardId], queryFn: () => api<Board>(`boards/${boardId}`), enabled: !!boardId });
	const lists = board.data?.lists ?? [];
	const listId = [chosenList, last?.listId].find((id) => lists.some((entry) => entry.id === id)) ?? lists[0]?.id ?? "";

	const create = useMutation({
		mutationFn: (card: NewCard) => api<{ id: string; url: string }>("cards", "POST", card),
		onSuccess: (card, { boardId: usedBoard, listId: usedList }) => {
			saveLastPlace({ boardId: usedBoard, listId: usedList });
			void queryClient.invalidateQueries({ queryKey: ["planka", "board", usedBoard] });
			if (messageId) void queryClient.invalidateQueries({ queryKey: ["planka", "email"] });
			onCreated(card);
		},
	});

	function submit(event: FormEvent) {
		event.preventDefault();
		create.mutate({ boardId, listId, name: name.trim(), description, dueDate: dayToIso(day), messageId, includeText: includeText && !!messageId });
	}

	if (boards.isError) return <PlankaProblem error={boards.error} onRetry={() => void boards.refetch()} />;
	if (boards.isPending) return <SkeletonRows count={3} />;
	if (!editable.length) return <EmptyState>{t("noEditableBoards")}</EmptyState>;
	const error = create.error ?? board.error;

	return (
		<form className="space-y-4" onSubmit={submit}>
			<Field label={t("name")} htmlFor="planka-name"><Input id="planka-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={1024} required /></Field>
			<div className="grid gap-4 sm:grid-cols-2">
				<Field label={t("board")} htmlFor="planka-board">
					<Select id="planka-board" containerClassName="w-full" value={boardId} onChange={(event) => { setChosenBoard(event.target.value); setChosenList(null); }}>
						{editable.map((entry) => <option key={entry.id} value={entry.id}>{`${entry.project} / ${entry.name}`}</option>)}
					</Select>
				</Field>
				<Field label={t("list")} htmlFor="planka-list">
					<Select id="planka-list" containerClassName="w-full" value={listId} disabled={!lists.length} onChange={(event) => setChosenList(event.target.value)}>
						{lists.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
					</Select>
				</Field>
			</div>
			<Field label={t("dueDate")} htmlFor="planka-due"><Input id="planka-due" type="date" value={day} onChange={(event) => setDay(event.target.value)} /></Field>
			<Field label={t("description")} htmlFor="planka-description" hint={t(messageId ? "descriptionEmailHint" : "descriptionHint")}>
				<Textarea id="planka-description" rows={4} value={description} maxLength={20_000} onChange={(event) => setDescription(event.target.value)} />
			</Field>
			{messageId && (
				<InfoRow asChild>
					<label>
						<Checkbox className="mt-1" checked={includeText} onChange={(event) => setIncludeText(event.target.checked)} />
						<span className="text-sm text-fg">{t("includeText")}<span className="block text-fg-muted">{t("includeTextHint")}</span></span>
					</label>
				</InfoRow>
			)}
			{error && <Alert tone="danger" role="alert">{error.message}</Alert>}
			<div className="flex justify-end gap-2">
				{onCancel && <Button type="button" variant="ghost" onClick={onCancel}>{t("cancel")}</Button>}
				<Button type="submit" disabled={!listId || !name.trim() || create.isPending}>{t(create.isPending ? "creating" : "create")}</Button>
			</div>
		</form>
	);
}
