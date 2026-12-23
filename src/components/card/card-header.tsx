"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import { Alert, Button, confirmDestructive, DialogHeader, DialogTitle, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, IconButton, Select } from "@mailflare/plugin-sdk/ui";
import { Archive, ArrowRight, Bell, BellOff, Copy, ExternalLink, FileText, Link2, ListChecks, MoreHorizontal, Trash2, Undo2, UserPlus, UserRound } from "@mailflare/plugin-sdk/host/components/icons";
import { positionAt } from "../card-utils";
import { PlaceFields, usePlace } from "../place-fields";
import { undoToast } from "../undo-toast";
import { useStrings } from "../use-strings";
import { FormDialog } from "./form-dialog";
import { InlineText } from "./inline-text";
import { useCard } from "./use-card";

function MoveDialog({ onClose }: { onClose: () => void }) {
	const t = useStrings();
	const { card, update } = useCard();
	const [chosen, setChosen] = useState<{ boardId: string; listId: string | null }>({ boardId: card.boardId, listId: card.listId });
	const place = usePlace([chosen]);
	const { boardId, listId } = place;
	return (
		<FormDialog title={t("moveCard")} submitLabel={t("move")} canSubmit={!!listId && listId !== card.listId} onSubmit={() => update({ boardId, listId })} onClose={onClose}>
			<PlaceFields place={place} onChange={setChosen} />
			{boardId !== card.boardId && <p className="text-sm text-fg-muted">{t("moveHint")}</p>}
		</FormDialog>
	);
}

function CardMenu({ onClose }: { onClose: () => void }) {
	const t = useStrings();
	const { card, board, canEdit, change, update } = useCard();
	const [isMoving, setMoving] = useState(false);
	const isMember = card.members.includes(board.userId);
	const isStory = card.type === "story";

	const cards = board.lists.find((list) => list.id === card.listId)?.cards ?? [];

	/** Puts the card away and closes the window; it can be brought back from the message or from the archive and the trash. */
	function store(place: "archive" | "trash") {
		const position = cards.find((entry) => entry.id === card.id)?.position;
		const undo = () => update({ listId: card.listId, position });
		update({ listId: place === "archive" ? board.archiveId : board.trashId, position: null }, () => undoToast(t(`moved.${place}`), t("undo"), undo));
		onClose();
	}

	function duplicate() {
		const position = positionAt(cards, cards.findIndex((entry) => entry.id === card.id) + 1);
		change({ path: `cards/${card.id}/copy`, method: "POST", body: { name: t("copyOf", { name: card.name }).slice(0, 1024), position }, onDone: () => toast.success(t("duplicated")) });
	}

	return (
		<>
			<DropdownMenu>
				<DropdownMenuTrigger asChild><IconButton aria-label={t("moreActions")} className="absolute right-12 top-4 p-1"><MoreHorizontal className="h-4 w-4" /></IconButton></DropdownMenuTrigger>
				<DropdownMenuContent variant="raised">
					{canEdit && <DropdownMenuItem icon={isMember ? <UserRound className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />} onSelect={() => change({ path: `cards/${card.id}/members/${board.userId}`, method: isMember ? "DELETE" : "PUT", preview: (current) => ({ ...current, members: isMember ? current.members.filter((id) => id !== board.userId) : [...current.members, board.userId] }) })}>{t(isMember ? "leave" : "join")}</DropdownMenuItem>}
					{/* A Planka administrator can look at a board without being on it, and follows nothing there. */}
					{board.members.some((member) => member.id === board.userId) && <DropdownMenuItem icon={card.isSubscribed ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />} onSelect={() => update({ isSubscribed: !card.isSubscribed })}>{t(card.isSubscribed ? "unfollow" : "follow")}</DropdownMenuItem>}
					<DropdownMenuSeparator />
					<DropdownMenuItem icon={<ExternalLink className="h-4 w-4" />} onSelect={() => window.open(card.url, "_blank", "noopener,noreferrer")}>{t("openPlanka")}</DropdownMenuItem>
					<DropdownMenuItem icon={<Link2 className="h-4 w-4" />} onSelect={() => void navigator.clipboard.writeText(card.url).then(() => toast.success(t("linkCopied")))}>{t("copyLink")}</DropdownMenuItem>
					{canEdit && (
						<>
							<DropdownMenuSeparator />
							<DropdownMenuItem icon={<ArrowRight className="h-4 w-4" />} onSelect={() => setMoving(true)}>{t("moveCard")}</DropdownMenuItem>
							<DropdownMenuItem icon={<Copy className="h-4 w-4" />} onSelect={duplicate}>{t("duplicate")}</DropdownMenuItem>
							{!board.hasOneType && <DropdownMenuItem icon={isStory ? <ListChecks className="h-4 w-4" /> : <FileText className="h-4 w-4" />} onSelect={() => update({ type: isStory ? "project" : "story" })}>{t(isStory ? "makeTask" : "makeStory")}</DropdownMenuItem>}
							<DropdownMenuSeparator />
							<DropdownMenuItem icon={<Archive className="h-4 w-4" />} onSelect={() => store("archive")}>{t("archive")}</DropdownMenuItem>
							<DropdownMenuItem destructive icon={<Trash2 className="h-4 w-4" />} onSelect={() => store("trash")}>{t("delete")}</DropdownMenuItem>
						</>
					)}
				</DropdownMenuContent>
			</DropdownMenu>
			{isMoving && <MoveDialog onClose={() => setMoving(false)} />}
		</>
	);
}

/** Why a card in the archive or the trash cannot be changed, and what can be done with it. */
function StoredNotice({ onClose }: { onClose: () => void }) {
	const t = useStrings();
	const { card, board, change, update } = useCard();
	const isTrash = card.listId === board.trashId;
	const previous = board.lists.find((list) => list.id === card.previousListId);

	async function deleteForever() {
		if (!(await confirmDestructive({ title: t("deleteForeverTitle"), message: t("deleteForeverMessage"), confirmLabel: t("deleteForever") }))) return;
		change({ path: `cards/${card.id}`, method: "DELETE" });
		onClose();
	}

	return (
		<Alert tone="warning" className="flex flex-wrap items-center justify-between gap-2">
			{t(isTrash ? "inTrash" : "inArchive")}
			{board.canEdit && (
				<span className="flex flex-wrap items-center gap-2">
					{previous && <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => update({ listId: previous.id })}><Undo2 className="h-3.5 w-3.5" />{t("restoreTo", { list: previous.name })}</Button>}
					{!isTrash && <Button type="button" variant="outline" size="sm" onClick={() => update({ listId: board.trashId, position: null })}>{t("delete")}</Button>}
					{isTrash && <Button type="button" variant="outline" size="sm" className="text-danger" onClick={() => void deleteForever()}>{t("deleteForever")}</Button>}
				</span>
			)}
		</Alert>
	);
}

export function CardHeader({ onClose }: { onClose: () => void }) {
	const t = useStrings();
	const { card, board, summary, isStored, canEdit, update } = useCard();
	const list = board.lists.find((entry) => entry.id === card.listId);
	return (
		<>
			<DialogHeader className="mb-0 pr-16">
				<DialogTitle className="text-xl"><InlineText value={card.name} label={t("name")} maxLength={1024} canEdit={canEdit} onSave={(name) => update({ name })} className="text-xl font-semibold text-fg" /></DialogTitle>
				<div className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">
					{board.canEdit
						? <Select aria-label={t("list")} className="py-1 text-sm" value={list?.id ?? ""} placeholder={t(isStored ? "chooseList" : "list")} onChange={(event) => update({ listId: event.target.value })}>{board.lists.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</Select>
						: list && <span className="text-fg">{list.name}</span>}
					<span>{summary ? `${summary.project} / ${board.name}` : board.name}</span>
				</div>
			</DialogHeader>
			<CardMenu onClose={onClose} />
			{isStored && <StoredNotice onClose={onClose} />}
		</>
	);
}
