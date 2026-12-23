"use client";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@mailflare/plugin-sdk/ui";
import { CardForm, type CardFormProps } from "./card-form";

export function CardDialog({ title, onClose, onCreated, ...form }: { title: string; onClose: () => void; onCreated?: () => void } & Omit<CardFormProps, "onCancel" | "onCreated">) {
	return (
		<Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
			<DialogContent aria-describedby={undefined}>
				<DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
				<div className="pt-4"><CardForm {...form} onCancel={onClose} onCreated={() => { onCreated?.(); onClose(); }} /></div>
			</DialogContent>
		</Dialog>
	);
}
