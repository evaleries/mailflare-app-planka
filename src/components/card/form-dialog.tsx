"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, Field, Input } from "@mailflare/plugin-sdk/ui";
import { useStrings } from "../use-strings";
import type { NameQuestion } from "./use-card";

type FormDialogProps = {
	title: string;
	submitLabel?: string;
	canSubmit?: boolean;
	onSubmit: () => void;
	onClose: () => void;
	/** Offers to take away what the form is about. */
	onRemove?: () => void;
	children: ReactNode;
};

/** A small form over the card window. It closes when it is sent. */
export function FormDialog({ title, submitLabel, canSubmit = true, onSubmit, onClose, onRemove, children }: FormDialogProps) {
	const t = useStrings();

	function submit(event: FormEvent) {
		event.preventDefault();
		onSubmit();
		onClose();
	}

	return (
		<Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
			<DialogContent aria-describedby={undefined} className="w-[min(420px,calc(100vw-32px))]">
				<DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
				<form className="space-y-4" onSubmit={submit}>
					{children}
					<div className="flex justify-end gap-2">
						{onRemove && <Button type="button" variant="ghost" className="mr-auto text-danger" onClick={() => { onRemove(); onClose(); }}>{t("remove")}</Button>}
						<Button type="button" variant="ghost" onClick={onClose}>{t("cancel")}</Button>
						<Button type="submit" disabled={!canSubmit}>{submitLabel ?? t("save")}</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}

export function NameDialog({ title, label, initial = "", maxLength = 128, onSave, onClose }: NameQuestion & { onClose: () => void }) {
	const [name, setName] = useState(initial);
	return (
		<FormDialog title={title} canSubmit={!!name.trim()} onSubmit={() => onSave(name.trim())} onClose={onClose}>
			<Field label={label} htmlFor="planka-ask-name"><Input id="planka-ask-name" autoFocus value={name} maxLength={maxLength} onChange={(event) => setName(event.target.value)} onFocus={(event) => event.target.select()} required /></Field>
		</FormDialog>
	);
}
