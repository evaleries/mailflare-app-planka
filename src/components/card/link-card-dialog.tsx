"use client";

import { useState } from "react";
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, Input } from "@mailflare/plugin-sdk/ui";
import type { BoardCard } from "../../types";
import { matchesSearch } from "../card-utils";
import { useStrings } from "../use-strings";
import { useCard } from "./use-card";

/** Enough to choose from; more words find the rest. */
const MAX_FOUND = 20;

/** Finds another card of the board. Enter takes the first one. */
export function LinkCardDialog({ onChoose, onClose }: { onChoose: (card: BoardCard) => void; onClose: () => void }) {
	const t = useStrings();
	const { card, board } = useCard();
	const [search, setSearch] = useState("");
	const found = board.lists
		.flatMap((list) => list.cards.filter((entry) => entry.id !== card.id && matchesSearch(entry, board, search)).map((entry) => ({ entry, list: list.name })))
		.slice(0, MAX_FOUND);

	function choose(entry: BoardCard) {
		onChoose(entry);
		onClose();
	}

	return (
		<Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
			<DialogContent aria-describedby={undefined} className="w-[min(420px,calc(100vw-32px))]">
				<DialogHeader><DialogTitle>{t("linkCard")}</DialogTitle></DialogHeader>
				<form className="space-y-3" onSubmit={(event) => { event.preventDefault(); if (found[0]) choose(found[0].entry); }}>
					<Input type="search" autoFocus aria-label={t("search")} placeholder={t("search")} value={search} maxLength={128} onChange={(event) => setSearch(event.target.value)} />
					<ul className="max-h-72 overflow-y-auto">
						{found.map(({ entry, list }) => (
							<li key={entry.id}>
								<Button type="button" variant="ghost" className="h-auto w-full justify-between gap-3 px-2 py-1.5 font-normal" onClick={() => choose(entry)}>
									<span className="min-w-0 truncate">{entry.name}</span><span className="shrink-0 text-xs text-fg-muted">{list}</span>
								</Button>
							</li>
						))}
					</ul>
					{!found.length && <p className="text-sm text-fg-muted">{t("noCards")}</p>}
				</form>
			</DialogContent>
		</Dialog>
	);
}
