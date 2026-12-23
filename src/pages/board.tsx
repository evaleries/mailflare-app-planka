"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, useEffect, useState } from "react";
import { Alert, Button, Checkbox, cn, EmptyState, Input, Select, SkeletonRows } from "@mailflare/plugin-sdk/ui";
import { ExternalLink, Plus } from "@mailflare/plugin-sdk/host/components/icons";
import { useChanges, usePlanka, usePlankaList } from "../components/api";
import { CardDialog } from "../components/card-dialog";
import { CardTile } from "../components/card-tile";
import { moveOnBoard, readLastPlace, saveLastPlace } from "../components/card-utils";
import { CardWindow } from "../components/card/card-window";
import { PlankaProblem } from "../components/planka-problem";
import { undoToast } from "../components/undo-toast";
import { useSorting } from "../components/use-sorting";
import { useStrings } from "../components/use-strings";
import type { Board, BoardCard, BoardSummary, StoredCards } from "../types";

/** Whether a card has all these words in its name, labels, members or fields. */
function matches(card: BoardCard, board: Board, words: string[]): boolean {
	if (!words.length) return true;
	const names = [...board.labels.filter((label) => card.labels.includes(label.id)), ...board.members.filter((member) => card.members.includes(member.id))].map((entry) => entry.name);
	const text = [card.name, ...names, ...card.fields].join(" ").toLowerCase();
	return words.every((word) => text.includes(word));
}

type ViewProps = { board: Board; search: string; onOpen: (cardId: string) => void };

function Columns({ board, search, onlyMine, onOpen }: ViewProps & { onlyMine: boolean }) {
	const t = useStrings();
	const [addingTo, setAddingTo] = useState<string | null>(null);
	const { mutate: change } = useChanges<Board>(`boards/${board.id}`);
	const words = search.toLowerCase().split(/\s+/).filter(Boolean);
	const isFiltered = onlyMine || words.length > 0;

	function move(cardId: string, listId: string, beforeId: string | null) {
		const moved = moveOnBoard(board, cardId, listId, beforeId);
		if (moved) change({ path: `cards/${cardId}`, method: "PATCH", body: { listId, position: moved.card.position }, preview: (current) => moveOnBoard(current, cardId, listId, beforeId)?.board ?? current });
	}
	function archive({ id, position }: BoardCard, listId: string) {
		const undo = () => change({ path: `cards/${id}`, method: "PATCH", body: { listId, position } });
		change({ path: `cards/${id}`, method: "PATCH", body: { listId: board.archiveId, position: null }, preview: (current) => ({ ...current, lists: current.lists.map((list) => ({ ...list, cards: list.cards.filter((card) => card.id !== id) })) }), onDone: () => undoToast(t("moved.archive"), t("undo"), undo) });
	}
	const sorting = useSorting(move);
	const drop = <li aria-hidden="true" className="h-1 shrink-0 rounded-full bg-primary" />;

	return (
		<div className="flex min-h-0 flex-1 items-start gap-3 overflow-x-auto px-4">
			{board.lists.map((list) => {
				const cards = list.cards.filter((card) => (!onlyMine || card.mine) && matches(card, board, words));
				const target = sorting.target?.listId === list.id ? sorting.target : null;
				return (
					<section key={list.id} aria-label={list.name} {...(board.canEdit ? sorting.list(list.id) : {})} className={cn("flex max-h-full w-72 shrink-0 flex-col gap-2 rounded-2xl bg-accent-surface p-2", target && "ring-2 ring-focus")}>
						<h2 className="flex items-center justify-between px-2 pt-1 text-sm font-semibold text-fg">{list.name}<span className="font-normal text-fg-muted">{cards.length + (isFiltered ? 0 : list.more)}</span></h2>
						<ul className="flex min-h-0 flex-col gap-2 overflow-y-auto">
							{cards.map((card) => (
								<Fragment key={card.id}>
									{target?.beforeId === card.id && drop}
									<li {...(board.canEdit ? sorting.item(card.id) : {})} className={cn("shrink-0", sorting.dragged === card.id && "opacity-50")}>
										<CardTile card={card} board={board} onOpen={() => onOpen(card.id)} targets={board.canEdit ? board.lists.filter((other) => other.id !== list.id) : []} onMove={(listId) => move(card.id, listId, null)} onArchive={() => archive(card, list.id)} />
									</li>
								</Fragment>
							))}
							{target && target.beforeId === null && drop}
							{cards.length === 0 && !target && <li className="px-2 py-1 text-sm text-fg-muted">{t("noCards")}</li>}
						</ul>
						{list.more > 0 && !isFiltered && <a href={board.url} target="_blank" rel="noopener noreferrer" className="px-2 text-sm text-accent hover:underline">{t("moreCards", { count: list.more })}</a>}
						{board.canEdit && <Button type="button" variant="ghost" size="sm" className="justify-start gap-1.5" onClick={() => setAddingTo(list.id)}><Plus className="h-4 w-4" />{t("addCard")}</Button>}
					</section>
				);
			})}
			{addingTo && <CardDialog title={t("newCard")} initial={{ boardId: board.id, listId: addingTo }} onClose={() => setAddingTo(null)} />}
		</div>
	);
}

/** What was archived or deleted. Opening a card there offers to bring it back. */
function Stored({ board, listId, search, onOpen }: ViewProps & { listId: string }) {
	const t = useStrings();
	// Asks when the person stops typing.
	const [asked, setAsked] = useState(search);
	useEffect(() => {
		const timer = setTimeout(() => setAsked(search.trim()), 300);
		return () => clearTimeout(timer);
	}, [search]);
	const stored = usePlankaList<StoredCards>(`lists/${listId}/cards${asked ? `?search=${encodeURIComponent(asked)}` : ""}`, { fresh: true });
	if (!stored.data) return <div className="px-4">{stored.error ? <Alert tone="danger" role="alert">{stored.error.message}</Alert> : <SkeletonRows />}</div>;
	const cards = stored.data.pages.flatMap((page) => page.cards);
	if (!cards.length) return <EmptyState>{t("noCards")}</EmptyState>;
	return (
		<div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4">
			<ul className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-4">{cards.map((card) => <li key={card.id}><CardTile card={card} board={board} onOpen={() => onOpen(card.id)} /></li>)}</ul>
			{stored.hasNextPage && <Button type="button" variant="outline" size="sm" disabled={stored.isFetchingNextPage} onClick={() => void stored.fetchNextPage()}>{t("showOlder")}</Button>}
		</div>
	);
}

/** One board as columns, with the card from the address (`?card=`) over it. */
export default function BoardPage({ params }: { params: { board?: string } }) {
	const t = useStrings();
	const router = useRouter();
	const cardId = useSearchParams().get("card");
	const [last] = useState(readLastPlace);
	const [onlyMine, setOnlyMine] = useState(false);
	const [search, setSearch] = useState("");
	const [place, setPlace] = useState<"board" | "archive" | "trash">("board");

	const boards = usePlanka<BoardSummary[]>("boards", { fresh: true });
	const boardId = params.board ?? boards.data?.find((entry) => entry.id === last?.boardId)?.id ?? boards.data?.[0]?.id ?? "";
	const board = usePlanka<Board>(`boards/${boardId}`, { enabled: !!boardId && boards.isSuccess, live: true });

	function open(id: string) {
		saveLastPlace({ boardId: id, listId: null });
		setPlace("board");
		router.push(`/planka/${id}`);
	}
	/** Only the address changes, so the board behind the window stays as it is, and the back button closes the window. */
	const showCard = (id: string | null) => window.history.pushState(null, "", id ? `${window.location.pathname}?card=${id}` : window.location.pathname);

	if (boards.isError && !boards.data) return <div className="mx-auto max-w-2xl px-4 py-8"><PlankaProblem error={boards.error} onRetry={() => void boards.refetch()} /></div>;
	if (!boards.data) return <div className="px-4"><SkeletonRows /></div>;
	if (!boards.data.length) return <EmptyState>{t("noBoards")}</EmptyState>;
	const view = board.data && { board: board.data, search, onOpen: showCard };

	return (
		<div className="flex h-full flex-col gap-4 pb-4">
			<div className="flex flex-wrap items-center gap-3 px-4">
				<Select aria-label={t("board")} className="py-1 text-sm" value={boards.data.some((entry) => entry.id === boardId) ? boardId : ""} placeholder={t("chooseBoard")} onChange={(event) => open(event.target.value)}>
					{boards.data.map((entry) => <option key={entry.id} value={entry.id}>{`${entry.project} / ${entry.name}`}</option>)}
				</Select>
				<Select aria-label={t("show")} className="py-1 text-sm" value={place} onChange={(event) => setPlace(event.target.value as typeof place)}>
					<option value="board">{t("place.active")}</option>
					<option value="archive">{t("place.archive")}</option>
					<option value="trash">{t("place.trash")}</option>
				</Select>
				<Input type="search" aria-label={t("search")} placeholder={t("search")} value={search} maxLength={128} onChange={(event) => setSearch(event.target.value)} className="h-8 w-48" />
				{place === "board" && <label className="flex items-center gap-2 text-sm text-fg"><Checkbox checked={onlyMine} onChange={(event) => setOnlyMine(event.target.checked)} />{t("onlyMine")}</label>}
				{board.data && <Button asChild variant="ghost" size="sm" className="gap-1.5"><a href={board.data.url} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" />{t("openPlanka")}</a></Button>}
				{board.data && !board.data.canEdit && <span className="text-sm text-fg-muted">{t("readOnly")}</span>}
			</div>
			{board.error && <div className="px-4"><Alert tone="danger" role="alert">{board.error.message}</Alert></div>}
			{board.isPending && <div className="px-4"><SkeletonRows /></div>}
			{view && place === "board" && <Columns key={boardId} {...view} onlyMine={onlyMine} />}
			{view && place !== "board" && <Stored key={place} {...view} listId={place === "archive" ? view.board.archiveId : view.board.trashId} />}
			{cardId && <CardWindow cardId={cardId} onClose={() => showCard(null)} onOpenCard={showCard} />}
		</div>
	);
}
