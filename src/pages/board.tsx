"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Badge, Button, Checkbox, cn, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger, EmptyState, IconButton, Panel, Select, SkeletonRows } from "@mailflare/plugin-sdk/ui";
import { ArrowRight, ExternalLink, MoreHorizontal, Plus } from "@mailflare/plugin-sdk/host/components/icons";
import { api, retryWhileConnecting } from "../components/api";
import { CardDialog } from "../components/card-dialog";
import { formatDue, isOverdue, readLastPlace, saveLastPlace } from "../components/card-utils";
import { PlankaProblem } from "../components/planka-problem";
import { useStrings } from "../components/use-strings";
import type { Board, BoardCard, BoardSummary } from "../types";

function CardTile({ card, targets, moving, onMove }: { card: BoardCard; targets: Board["lists"]; moving: boolean; onMove: (listId: string) => void }) {
	const t = useStrings();
	const details = [
		card.tasks && t("tasks", card.tasks),
		card.comments > 0 && t("comments", { count: card.comments }),
		card.members.join(", "),
	].filter(Boolean);
	return (
		<Panel asChild padding="none" radius="2xl" className={cn("space-y-1.5 p-3 text-sm", moving && "opacity-50")}>
			<li aria-busy={moving}>
				<div className="flex items-start justify-between gap-2">
					<a href={card.url} target="_blank" rel="noopener noreferrer" className="min-w-0 break-words font-medium text-fg hover:underline">{card.name}</a>
					{targets.length > 0 && (
						<DropdownMenu>
							<DropdownMenuTrigger asChild><IconButton aria-label={t("cardMenu", { name: card.name })} disabled={moving} className="-mr-1 -mt-1 shrink-0"><MoreHorizontal className="h-4 w-4" /></IconButton></DropdownMenuTrigger>
							<DropdownMenuContent>
								<DropdownMenuLabel>{t("moveTo")}</DropdownMenuLabel>
								{targets.map((list) => <DropdownMenuItem key={list.id} icon={<ArrowRight className="h-4 w-4" />} onSelect={() => onMove(list.id)}>{list.name}</DropdownMenuItem>)}
							</DropdownMenuContent>
						</DropdownMenu>
					)}
				</div>
				{card.labels.length > 0 && <div className="flex flex-wrap gap-1">{card.labels.map((label, index) => <Badge key={index} variant="outline">{label}</Badge>)}</div>}
				{card.dueDate && <p className={cn("text-xs", isOverdue(card) ? "text-danger" : "text-fg-muted")}>{t(isOverdue(card) ? "overdue" : "due", { date: formatDue(card.dueDate) })}</p>}
				{details.length > 0 && <p className="text-xs text-fg-muted">{details.join(" · ")}</p>}
			</li>
		</Panel>
	);
}

/** One board as columns. Cards open in Planka, which has everything this screen does not. */
export default function BoardPage({ params }: { params: { board?: string } }) {
	const t = useStrings();
	const router = useRouter();
	const queryClient = useQueryClient();
	const [last] = useState(readLastPlace);
	const [onlyMine, setOnlyMine] = useState(false);
	const [addingTo, setAddingTo] = useState<string | null>(null);

	const boards = useQuery({ queryKey: ["planka", "boards"], queryFn: () => api<BoardSummary[]>("boards"), refetchOnMount: "always", ...retryWhileConnecting });
	const boardId = params.board ?? boards.data?.find((entry) => entry.id === last?.boardId)?.id ?? boards.data?.[0]?.id ?? "";
	// Others work on the board in Planka at the same time.
	const board = useQuery({ queryKey: ["planka", "board", boardId], queryFn: () => api<Board>(`boards/${boardId}`), enabled: !!boardId && boards.isSuccess, refetchOnMount: "always", refetchOnWindowFocus: "always" });
	const move = useMutation({
		mutationFn: ({ cardId, listId }: { cardId: string; listId: string }) => api(`cards/${cardId}`, "PATCH", { boardId, listId }),
		onSettled: () => queryClient.invalidateQueries({ queryKey: ["planka", "board", boardId] }),
	});

	function open(id: string) {
		saveLastPlace({ boardId: id, listId: null });
		router.push(`/planka/${id}`);
	}

	if (boards.isError) return <div className="mx-auto max-w-2xl px-4 py-8"><PlankaProblem error={boards.error} onRetry={() => void boards.refetch()} /></div>;
	if (boards.isPending) return <div className="px-4"><SkeletonRows /></div>;
	if (!boards.data.length) return <EmptyState>{t("noBoards")}</EmptyState>;
	const error = move.error ?? board.error;

	return (
		<div className="flex h-full flex-col gap-4 pb-4">
			<div className="flex flex-wrap items-center gap-3 px-4">
				<Select aria-label={t("board")} value={boardId} placeholder={t("chooseBoard")} onChange={(event) => open(event.target.value)}>
					{boards.data.map((entry) => <option key={entry.id} value={entry.id}>{`${entry.project} / ${entry.name}`}</option>)}
				</Select>
				<label className="flex items-center gap-2 text-sm text-fg"><Checkbox checked={onlyMine} onChange={(event) => setOnlyMine(event.target.checked)} />{t("onlyMine")}</label>
				{board.data && <Button asChild variant="ghost" size="sm" className="gap-1.5"><a href={board.data.url} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" />{t("openPlanka")}</a></Button>}
				{board.data && !board.data.canEdit && <span className="text-sm text-fg-muted">{t("readOnly")}</span>}
			</div>
			{error && <div className="px-4"><Alert tone="danger" role="alert">{error.message}</Alert></div>}
			{board.isPending && <div className="px-4"><SkeletonRows /></div>}
			{board.data && (
				<div className="flex min-h-0 flex-1 items-start gap-3 overflow-x-auto px-4">
					{board.data.lists.map((list) => {
						const cards = onlyMine ? list.cards.filter((card) => card.mine) : list.cards;
						return (
							<section key={list.id} aria-label={list.name} className="flex max-h-full w-72 shrink-0 flex-col gap-2 rounded-2xl bg-surface-strong p-2">
								<h2 className="flex items-center justify-between px-2 pt-1 text-sm font-semibold text-fg">{list.name}<span className="font-normal text-fg-muted">{cards.length + (onlyMine ? 0 : list.more)}</span></h2>
								<ul className="min-h-0 space-y-2 overflow-y-auto">
									{cards.map((card) => <CardTile key={card.id} card={card} targets={board.data.canEdit ? board.data.lists.filter((other) => other.id !== list.id) : []} moving={move.isPending && move.variables.cardId === card.id} onMove={(listId) => move.mutate({ cardId: card.id, listId })} />)}
									{cards.length === 0 && <li className="px-2 py-1 text-sm text-fg-muted">{t("noCards")}</li>}
								</ul>
								{list.more > 0 && !onlyMine && <a href={board.data.url} target="_blank" rel="noopener noreferrer" className="px-2 text-sm text-accent hover:underline">{t("moreCards", { count: list.more })}</a>}
								{board.data.canEdit && <Button type="button" variant="ghost" size="sm" className="justify-start gap-1.5" onClick={() => setAddingTo(list.id)}><Plus className="h-4 w-4" />{t("addCard")}</Button>}
							</section>
						);
					})}
				</div>
			)}
			{addingTo && <CardDialog title={t("newCard")} initial={{ boardId, listId: addingTo }} onClose={() => setAddingTo(null)} />}
		</div>
	);
}
