"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Badge, cn, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger, IconButton, Panel } from "@mailflare/plugin-sdk/ui";
import { AlignLeft, Archive, ArrowRight, CheckSquare2, Clock, MessageCircle, MoreHorizontal, Paperclip } from "@mailflare/plugin-sdk/host/components/icons";
import type { Board, BoardCard } from "../types";
import { formatDue, isOverdue } from "./card-utils";
import { LabelChip } from "./label-chip";
import { MemberAvatar } from "./member-avatar";
import { StopwatchTime } from "./stopwatch-time";
import { useStrings } from "./use-strings";

/** One small sign on a card. `label` says it in words. */
function Fact({ label, icon, children, className }: { label: string; icon: ReactNode; children?: ReactNode; className?: string }) {
	return (
		<span title={label} className={cn("inline-flex items-center gap-1", className)}>
			{icon}
			<span aria-hidden="true">{children}</span>
			<span className="sr-only">{label}</span>
		</span>
	);
}

type CardTileProps = {
	card: BoardCard;
	board: Board;
	onOpen: () => void;
	/** Lists it can be moved to. None: this person may not, or it is not on the board. */
	targets?: { id: string; name: string }[];
	onMove?: (listId: string) => void;
	onArchive?: () => void;
};

/** A card as it lies on the board. The whole of it opens the card. */
export function CardTile({ card, board, onOpen, targets = [], onMove, onArchive }: CardTileProps) {
	const t = useStrings();
	const labels = board.labels.filter((label) => card.labels.includes(label.id));
	const members = board.members.filter((member) => card.members.includes(member.id));
	const unread = board.unread[card.id] ?? 0;
	const small = "h-3.5 w-3.5";
	return (
		<Panel padding="none" radius="2xl" className="relative overflow-hidden text-sm transition-shadow hover:shadow-lg">
			{card.cover && <img src={card.cover} alt="" loading="lazy" draggable={false} className="h-28 w-full object-cover" />}
			<div className="space-y-2 p-3">
				{labels.length > 0 && <div className="flex flex-wrap gap-1 pr-6">{labels.map((label) => <LabelChip key={label.id} label={label} />)}</div>}
				<Link
					href={`/planka/${board.id}?card=${card.id}`}
					prefetch={false}
					draggable={false}
					onClick={(event) => {
						if (event.metaKey || event.ctrlKey || event.shiftKey) return;
						event.preventDefault();
						onOpen();
					}}
					className={cn("block break-words font-medium text-fg after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-focus", !labels.length && "pr-6")}
				>
					{card.name}
				</Link>
				{card.fields.length > 0 && <div className="flex flex-wrap gap-1">{card.fields.map((value, index) => <Badge key={index} variant="outline" className="max-w-full normal-case"><span className="truncate">{value}</span></Badge>)}</div>}
				<div className="flex items-end justify-between gap-2 text-xs text-fg-muted empty:hidden">
					<div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
						{unread > 0 && <span title={t("unread", { count: unread })} className="rounded-md bg-danger px-1.5 font-semibold text-on-fill"><span aria-hidden="true">{unread}</span><span className="sr-only">{t("unread", { count: unread })}</span></span>}
						{card.dueDate && <span className={cn(isOverdue(card) && "font-medium text-danger")}>{t(isOverdue(card) ? "overdue" : "due", { date: formatDue(card.dueDate) })}</span>}
						{card.stopwatch && <Fact label={t("stopwatch")} icon={<Clock className={small} />}><StopwatchTime stopwatch={card.stopwatch} /></Fact>}
						{card.hasDescription && <Fact label={t("hasDescription")} icon={<AlignLeft className={small} />} />}
						{card.tasks && <Fact label={t("tasks", card.tasks)} icon={<CheckSquare2 className={small} />} className={card.tasks.done === card.tasks.total ? "text-success" : undefined}>{`${card.tasks.done}/${card.tasks.total}`}</Fact>}
						{card.comments > 0 && <Fact label={t("comments", { count: card.comments })} icon={<MessageCircle className={small} />}>{card.comments}</Fact>}
						{card.files > 0 && <Fact label={t("fileCount", { count: card.files })} icon={<Paperclip className={small} />}>{card.files}</Fact>}
					</div>
					{members.length > 0 && <div className="flex shrink-0 -space-x-1">{members.map((member) => <MemberAvatar key={member.id} member={member} />)}</div>}
				</div>
			</div>
			{targets.length > 0 && (
				<DropdownMenu>
					<DropdownMenuTrigger asChild><IconButton aria-label={t("cardMenu", { name: card.name })} className="absolute right-1.5 top-1.5 bg-surface p-1.5"><MoreHorizontal className="h-4 w-4" /></IconButton></DropdownMenuTrigger>
					<DropdownMenuContent>
						<DropdownMenuLabel>{t("moveTo")}</DropdownMenuLabel>
						{targets.map((list) => <DropdownMenuItem key={list.id} icon={<ArrowRight className="h-4 w-4" />} onSelect={() => onMove?.(list.id)}>{list.name}</DropdownMenuItem>)}
						<DropdownMenuSeparator />
						<DropdownMenuItem icon={<Archive className="h-4 w-4" />} onSelect={onArchive}>{t("archive")}</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			)}
		</Panel>
	);
}
