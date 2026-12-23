"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import toast from "react-hot-toast";
import { cn, confirmDestructive, Dialog, DialogContent, DialogHeader, DialogTitle, SkeletonRows } from "@mailflare/plugin-sdk/ui";
import type { Board, BoardSummary, Card } from "../../types";
import { api, ApiError, refreshCards, useChanges, usePlanka } from "../api";
import { PlankaProblem } from "../planka-problem";
import { useStrings } from "../use-strings";
import { CardDescription } from "./card-description";
import { CardDetails } from "./card-details";
import { CardFields } from "./card-fields";
import { CardFiles } from "./card-files";
import { CardHeader } from "./card-header";
import { CardTalk } from "./card-talk";
import { CardTasks } from "./card-tasks";
import { NameDialog } from "./form-dialog";
import { CardContext, type CardContextValue, type NameQuestion } from "./use-card";

/** Cloudflare takes no larger request on its smaller plans, and the form around the file needs some room. */
const MAX_UPLOAD = 99 * 1024 * 1024;

/** Sends files to the card one after the other. */
function useUpload(cardId: string) {
	const t = useStrings();
	const queryClient = useQueryClient();
	const [uploading, setUploading] = useState<string[]>([]);
	const { mutate } = useMutation({
		scope: { id: `planka-upload:${cardId}` },
		mutationFn: (file: File) => {
			const form = new FormData();
			// Planka reads the fields before the file. The end of a long name has the extension.
			form.set("type", "file");
			form.set("name", file.name.slice(-128));
			form.set("file", file);
			return api(`cards/${cardId}/files`, "POST", form);
		},
		onError: (error, file) => toast.error(`${file.name}: ${error.message}`),
		onSettled: async (_data, _error, file) => {
			await refreshCards(queryClient, `cards/${cardId}`);
			setUploading((names) => names.toSpliced(names.indexOf(file.name), 1));
		},
	});
	function upload(files: File[]) {
		for (const file of files) {
			if (file.size > MAX_UPLOAD) {
				toast.error(t("tooLarge", { name: file.name }));
				continue;
			}
			setUploading((names) => [...names, file.name]);
			mutate(file);
		}
	}
	return { upload, uploading };
}

function CardContent({ card, board, onClose, onOpenCard }: { card: Card; board: Board; onClose: () => void; onOpenCard: (cardId: string) => void }) {
	const t = useStrings();
	const boards = usePlanka<BoardSummary[]>("boards");
	const [question, setQuestion] = useState<NameQuestion | null>(null);
	const [isDropping, setDropping] = useState(false);
	const { mutate: change } = useChanges<Card>(`cards/${card.id}`);
	const { upload, uploading } = useUpload(card.id);
	const isStored = card.listId === board.archiveId || card.listId === board.trashId;
	const canEdit = board.canEdit && !isStored;
	const summary = boards.data?.find((entry) => entry.id === board.id);

	const context: CardContextValue = {
		card, board, summary, isStored, canEdit, change, upload, uploading,
		update: (fields, onDone) => change({ path: `cards/${card.id}`, method: "PATCH", body: fields, preview: (current) => ({ ...current, ...fields }), onDone }),
		openCard: onOpenCard,
		askName: setQuestion,
	};

	const hasFiles = (event: DragEvent) => canEdit && event.dataTransfer.types.includes("Files");
	function onPaste(event: ClipboardEvent) {
		if (!canEdit || !event.clipboardData.files.length) return;
		event.preventDefault();
		upload([...event.clipboardData.files]);
	}

	return (
		<CardContext.Provider value={context}>
			{/* Files can be dropped or pasted anywhere in the window; the button for them is in its own section. */}
			<div className="sticky top-4 z-10 h-0">{isDropping && <p className="mx-auto w-fit rounded-lg bg-primary px-3 py-2 text-sm font-medium text-on-fill shadow-lg">{t("dropFiles")}</p>}</div>
			<div
				className={cn("flex min-h-full flex-col gap-5 p-5 sm:p-6", isDropping && "bg-accent-tint")}
				onPaste={onPaste}
				onDragOver={(event) => { if (hasFiles(event)) { event.preventDefault(); setDropping(true); } }}
				onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false); }}
				onDrop={(event) => {
					if (!hasFiles(event)) return;
					event.preventDefault();
					setDropping(false);
					upload([...event.dataTransfer.files]);
				}}
			>
				<CardHeader onClose={onClose} />
				<div className="grid gap-x-8 gap-y-6 md:grid-cols-[minmax(0,1fr)_240px] md:grid-rows-[auto_1fr]">
					<CardDetails className="md:col-start-2" />
					<div className="min-w-0 space-y-6 md:col-start-1 md:row-span-2 md:row-start-1">
						{card.type === "story" && <StoryCover card={card} />}
						<CardDescription />
						{card.type === "project" && <CardTasks />}
						<CardFiles />
						<CardTalk />
					</div>
					<CardFields className="md:col-start-2" />
				</div>
			</div>
			{question && <NameDialog {...question} onClose={() => setQuestion(null)} />}
		</CardContext.Provider>
	);
}

function StoryCover({ card }: { card: Card }) {
	const cover = card.files.find((file) => file.id === card.coverId);
	return cover?.type === "file" && cover.thumbnail ? <img src={cover.thumbnail.replace("-360.", "-720.")} alt={cover.name} className="max-h-96 w-full rounded-2xl object-cover" /> : null;
}

/** One card with everything on it, over whatever is on the screen. */
export function CardWindow({ cardId, onClose, onOpenCard }: { cardId: string; onClose: () => void; onOpenCard: (cardId: string) => void }) {
	const t = useStrings();
	const queryClient = useQueryClient();
	const body = useRef<HTMLDivElement>(null);
	const card = usePlanka<Card>(`cards/${cardId}`, { live: true });
	const board = usePlanka<Board>(`boards/${card.data?.boardId}`, { enabled: !!card.data, live: true });
	// What is on the screen stays when Planka cannot be asked again for a moment, unless the card is gone.
	const isGone = card.error instanceof ApiError && card.error.status === 404;
	const error = card.data && !isGone ? (board.data ? null : board.error) : card.error;

	// Whoever sees something new on a card has read it, here and in Planka's bell.
	const unread = board.data?.unread[cardId] ?? 0;
	useEffect(() => {
		if (unread) void api(`cards/${cardId}/read`, "POST").then(() => refreshCards(queryClient), () => undefined);
	}, [cardId, unread, queryClient]);

	/** Saves the field that is being edited, and asks before a longer text is lost. */
	async function leave(go: () => void) {
		const focused = document.activeElement;
		if (focused instanceof HTMLElement && body.current?.contains(focused)) focused.blur();
		if (body.current?.querySelector("[data-unsaved]") && !(await confirmDestructive({ title: t("discardTitle"), message: t("discardMessage"), confirmLabel: t("discard") }))) return;
		go();
	}

	return (
		<Dialog open onOpenChange={(open) => { if (!open) void leave(onClose); }}>
			<DialogContent
				aria-describedby={undefined}
				className="w-[min(960px,calc(100vw-32px))] p-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-full max-sm:rounded-none"
				// Escape in a field ends the editing there first.
				onEscapeKeyDown={(event) => { if (event.target instanceof Element && event.target.closest("[data-escapes]")) event.preventDefault(); }}
			>
				<div ref={body}>
					{card.data && board.data && !isGone
						? <CardContent key={cardId} card={card.data} board={board.data} onClose={onClose} onOpenCard={(id) => void leave(() => onOpenCard(id))} />
						: (
							<div className="p-6">
								<DialogHeader><DialogTitle>{t("card")}</DialogTitle></DialogHeader>
								{error ? <PlankaProblem error={error} onRetry={() => void (card.error ? card.refetch() : board.refetch())} /> : <SkeletonRows />}
							</div>
						)}
				</div>
			</DialogContent>
		</Dialog>
	);
}
