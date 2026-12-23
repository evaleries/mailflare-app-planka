"use client";

import { useState } from "react";
import { Button, cn, confirmDestructive, Dialog, DialogContent, DialogHeader, DialogTitle, Field, Input } from "@mailflare/plugin-sdk/ui";
import { Check, Pencil } from "@mailflare/plugin-sdk/host/components/icons";
import type { Board, Label } from "../../types";
import { useChanges } from "../api";
import { positionAtEnd } from "../card-utils";
import { colorName, LABEL_COLORS, LabelChip, labelStyle } from "../label-chip";
import { useStrings } from "../use-strings";
import { useCard } from "./use-card";

type Draft = { id: string | null; name: string; color: string };

/** The labels of the whole board: make, change and delete them. */
export function LabelsDialog({ onAdd, onClose }: { onAdd: (labelId: string) => void; onClose: () => void }) {
	const t = useStrings();
	const { board } = useCard();
	const { mutate } = useChanges<Board>(`boards/${board.id}`);
	const [draft, setDraft] = useState<Draft>({ id: null, name: "", color: LABEL_COLORS[0] });
	const reset = () => setDraft({ id: null, name: "", color: LABEL_COLORS[0] });

	function save() {
		const fields = { name: draft.name.trim() || null, color: draft.color };
		if (draft.id) mutate({ path: `labels/${draft.id}`, method: "PATCH", body: fields, preview: (current) => ({ ...current, labels: current.labels.map((label) => (label.id === draft.id ? { ...label, ...fields } : label)) }) });
		else mutate({ path: `boards/${board.id}/labels`, method: "POST", body: { ...fields, position: positionAtEnd(board.labels) }, onDone: onAdd });
		reset();
	}

	async function remove({ id, name, color }: Label) {
		if (!(await confirmDestructive({ title: t("deleteLabelTitle", { name: name ?? colorName(color) }), message: t("deleteLabelMessage"), confirmLabel: t("delete") }))) return;
		mutate({ path: `labels/${id}`, method: "DELETE", preview: (current) => ({ ...current, labels: current.labels.filter((label) => label.id !== id) }) });
		reset();
	}

	const editing = board.labels.find((label) => label.id === draft.id);
	return (
		<Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
			<DialogContent aria-describedby={undefined} className="w-[min(420px,calc(100vw-32px))]">
				<DialogHeader><DialogTitle>{t("labels")}</DialogTitle></DialogHeader>
				<div className="space-y-5">
					{board.labels.length > 0 && (
						<ul className="flex flex-wrap gap-2">
							{board.labels.map((label) => (
								<li key={label.id}>
									<Button type="button" variant="ghost" size="sm" aria-label={t("editLabel", { name: label.name ?? colorName(label.color) })} aria-pressed={label.id === draft.id} className={cn("gap-1 px-1", label.id === draft.id && "bg-surface-muted")} onClick={() => setDraft({ id: label.id, name: label.name ?? "", color: label.color })}>
										<LabelChip label={label} /><Pencil className="h-3 w-3 text-fg-muted" />
									</Button>
								</li>
							))}
						</ul>
					)}
					<form className="space-y-4" onSubmit={(event) => { event.preventDefault(); save(); }}>
						<h3 className="text-sm font-semibold text-fg">{t(editing ? "changeLabel" : "newLabel")}</h3>
						<Field label={t("labelName")} htmlFor="planka-label-name"><Input id="planka-label-name" value={draft.name} maxLength={128} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></Field>
						<div role="group" aria-label={t("color")} className="grid grid-cols-7 gap-1.5 sm:grid-cols-10">
							{LABEL_COLORS.map((color) => (
								<Button key={color} type="button" variant="ghost" size="icon" aria-label={colorName(color)} aria-pressed={color === draft.color} title={colorName(color)} style={labelStyle(color)} className="h-7 rounded-md p-0 hover:opacity-80" onClick={() => setDraft({ ...draft, color })}>
									{color === draft.color && <Check className="h-4 w-4" />}
								</Button>
							))}
						</div>
						<div className="flex justify-end gap-2">
							{editing && <Button type="button" variant="ghost" className="mr-auto text-danger" onClick={() => void remove(editing)}>{t("delete")}</Button>}
							{editing && <Button type="button" variant="ghost" onClick={reset}>{t("cancel")}</Button>}
							<Button type="submit">{t(editing ? "save" : "addLabel")}</Button>
						</div>
					</form>
				</div>
			</DialogContent>
		</Dialog>
	);
}
