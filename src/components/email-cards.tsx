"use client";

import { useState } from "react";
import { Badge, Button, cn, type PluginSlotProps } from "@mailflare/plugin-sdk/ui";
import { Columns2 } from "@mailflare/plugin-sdk/host/components/icons";
import type { EmailCards as Answer, LinkedCard } from "../types";
import { usePlanka } from "./api";
import { CardDialog } from "./card-dialog";
import { formatDue, isOverdue } from "./card-utils";
import { useStrings } from "./use-strings";

function CardLine({ card }: { card: LinkedCard }) {
	const t = useStrings();
	return (
		<li className="flex min-w-0 items-center gap-2">
			<a href={card.url} target="_blank" rel="noopener noreferrer" className="truncate font-medium text-accent hover:underline">{card.name}</a>
			<Badge variant={card.done ? "success" : "outline"} className="shrink-0">{card.list ?? t("archived")}</Badge>
			{card.dueDate && !card.done && <span className={cn("shrink-0", isOverdue(card) ? "text-danger" : "text-fg-muted")}>{t(isOverdue(card) ? "overdue" : "due", { date: formatDue(card.dueDate) })}</span>}
		</li>
	);
}

/** Under the subject of an open conversation: the cards made from any of its emails, and a button for a new one. Quiet for people without Planka. */
export function EmailCards({ messageId, emails, className }: PluginSlotProps["mail.conversation"]) {
	const t = useStrings();
	const [creating, setCreating] = useState(false);
	const answer = usePlanka<Answer>(`emails/${encodeURIComponent(messageId)}`, { fresh: true });
	const state = answer.data?.state;
	if (answer.isPending || (state && state !== "connected" && state !== "available")) return null;
	const cards = answer.data?.cards ?? [];

	return (
		<div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 pb-2 text-xs", className)}>
			{cards.length > 0 && <ul aria-label={t("emailCards")} className="min-w-0 space-y-1">{cards.map((card) => <CardLine key={card.id} card={card} />)}</ul>}
			<Button type="button" variant="outline" size="sm" className="gap-1.5 text-xs text-fg-muted" onClick={() => setCreating(true)}><Columns2 className="h-3.5 w-3.5" />{t("addToPlanka")}</Button>
			{creating && <CardDialog title={t("cardFromEmail")} messageId={messageId} emails={emails} onClose={() => setCreating(false)} onCreated={() => void answer.refetch()} />}
		</div>
	);
}
