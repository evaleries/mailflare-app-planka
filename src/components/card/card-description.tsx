"use client";

import { useState } from "react";
import { Button, Textarea, confirmDestructive } from "@mailflare/plugin-sdk/ui";
import { Pencil } from "@mailflare/plugin-sdk/host/components/icons";
import { useStrings } from "../use-strings";
import { Markdown } from "./markdown";
import { SectionTitle } from "./section-title";
import { useCard } from "./use-card";

export function CardDescription() {
	const t = useStrings();
	const { card, canEdit, update } = useCard();
	const [draft, setDraft] = useState<string | null>(null);
	const isChanged = draft !== null && draft.trim() !== card.description.trim();

	function save() {
		if (isChanged) update({ description: draft.trim() });
		setDraft(null);
	}
	async function cancel() {
		if (!isChanged || (await confirmDestructive({ title: t("discardTitle"), message: t("discardMessage"), confirmLabel: t("discard") }))) setDraft(null);
	}

	if (!card.description && !canEdit) return null;
	return (
		<section>
			<SectionTitle title={t("description")}>
				{canEdit && draft === null && card.description && <Button type="button" variant="ghost" size="sm" className="gap-1.5" onClick={() => setDraft(card.description)}><Pencil className="h-3.5 w-3.5" />{t("edit")}</Button>}
			</SectionTitle>
			{draft !== null && (
				<div className="space-y-2">
					<Textarea
						autoFocus
						data-escapes
						data-unsaved={isChanged || undefined}
						aria-label={t("description")}
						value={draft}
						onChange={(event) => setDraft(event.target.value)}
						onKeyDown={(event) => {
							if (event.key === "Escape") void cancel();
							if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) save();
						}}
						className="field-sizing-content max-h-[50dvh] min-h-40"
					/>
					<div className="flex items-center gap-2">
						<Button type="button" size="sm" onClick={save}>{t("save")}</Button>
						<Button type="button" size="sm" variant="ghost" onClick={() => void cancel()}>{t("cancel")}</Button>
						<span className="ml-auto text-xs text-fg-muted">{t("markdownHint")}</span>
					</div>
				</div>
			)}
			{draft === null && card.description && <Markdown text={card.description} />}
			{draft === null && !card.description && <Button type="button" variant="outline" size="sm" onClick={() => setDraft("")}>{t("addDescription")}</Button>}
		</section>
	);
}
