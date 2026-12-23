"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Badge, Button, cn, type PluginSlotProps } from "@mailflare/plugin-sdk/ui";
import { Columns2, Plus } from "@mailflare/plugin-sdk/host/components/icons";
import type { EmailCards as Answer, LinkedCard } from "../types";
import { api } from "./api";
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

/** Above an open email: the cards made from its conversation, and a button for a new one. Quiet for people without Planka. */
export function EmailCards({ messageId }: PluginSlotProps["message.reader.panel"]) {
	const t = useStrings();
	const [creating, setCreating] = useState(false);
	// Asked again on every visit: a card moves in Planka without telling Mailflare.
	const answer = useQuery({ queryKey: ["planka", "email", messageId], queryFn: () => api<Answer>(`emails/${encodeURIComponent(messageId)}`), refetchOnMount: "always" });
	const subject = useQuery({ queryKey: ["planka", "email-subject", messageId], queryFn: () => api<{ subject: string }>(`emails/${encodeURIComponent(messageId)}/subject`), enabled: creating });
	const state = answer.data?.state;
	if (answer.isPending || (state && state !== "connected" && state !== "available")) return null;
	const cards = answer.data?.cards ?? [];

	return (
		<div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
			{cards.length > 0 && <ul aria-label={t("emailCards")} className="min-w-0 space-y-1">{cards.map((card) => <CardLine key={card.id} card={card} />)}</ul>}
			<Button type="button" variant="ghost" size="sm" className="gap-1.5 text-xs text-fg-muted" onClick={() => setCreating(true)}>
				{cards.length ? <Plus className="h-3.5 w-3.5" /> : <Columns2 className="h-3.5 w-3.5" />}
				{t("addCard")}
			</Button>
			{creating && !subject.isPending && <CardDialog title={t("cardFromEmail")} messageId={messageId} initial={{ name: subject.data?.subject }} onClose={() => setCreating(false)} />}
		</div>
	);
}
