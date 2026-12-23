"use client";

import { lazy, Suspense, useState } from "react";
import { Badge, Button, cn, type PluginSlotProps } from "@mailflare/plugin-sdk/ui";
import { Columns2 } from "@mailflare/plugin-sdk/host/components/icons";
import type { EmailCards as Answer, LinkedCard } from "../types";
import { usePlanka } from "./api";
import { formatDue, isOverdue } from "./card-utils";
import { useStrings } from "./use-strings";

// This file is loaded with every page of Mailflare, the windows only when they open.
const CardDialog = lazy(() => import("./card-dialog").then((module) => ({ default: module.CardDialog })));
const CardWindow = lazy(() => import("./card/card-window").then((module) => ({ default: module.CardWindow })));

function CardLine({ card, onOpen }: { card: LinkedCard; onOpen: () => void }) {
	const t = useStrings();
	return (
		<li className="flex min-w-0 items-center gap-2">
			<Button type="button" variant="ghost" className="h-auto min-w-0 rounded-none p-0 text-xs text-accent hover:bg-transparent hover:underline" onClick={onOpen}><span className="truncate">{card.name}</span></Button>
			<Badge variant={card.done ? "success" : "outline"} className="shrink-0">{card.list ?? t("archived")}</Badge>
			{card.dueDate && !card.done && <span className={cn("shrink-0", isOverdue(card) ? "text-danger" : "text-fg-muted")}>{t(isOverdue(card) ? "overdue" : "due", { date: formatDue(card.dueDate) })}</span>}
		</li>
	);
}

/** Under the subject of an open conversation: the cards made from any of its emails, and a button for a new one. Quiet for people without Planka. */
export function EmailCards({ messageId, emails, className }: PluginSlotProps["mail.conversation"]) {
	const t = useStrings();
	const [creating, setCreating] = useState(false);
	const [openCard, setOpenCard] = useState<string | null>(null);
	const answer = usePlanka<Answer>(`emails/${encodeURIComponent(messageId)}`, { fresh: true });
	const state = answer.data?.state;
	if (answer.isPending || (state && state !== "connected" && state !== "available")) return null;
	const cards = answer.data?.cards ?? [];

	return (
		<div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 pb-2 text-xs", className)}>
			{cards.length > 0 && <ul aria-label={t("emailCards")} className="min-w-0 space-y-1">{cards.map((card) => <CardLine key={card.id} card={card} onOpen={() => setOpenCard(card.id)} />)}</ul>}
			<Button type="button" variant="outline" size="sm" className="gap-1.5 text-xs text-fg-muted" onClick={() => setCreating(true)}><Columns2 className="h-3.5 w-3.5" />{t("addToPlanka")}</Button>
			<Suspense fallback={null}>
				{creating && <CardDialog title={t("cardFromEmail")} messageId={messageId} emails={emails} onClose={() => setCreating(false)} onCreated={() => void answer.refetch()} />}
				{openCard && <CardWindow cardId={openCard} onClose={() => setOpenCard(null)} onOpenCard={setOpenCard} />}
			</Suspense>
		</div>
	);
}
