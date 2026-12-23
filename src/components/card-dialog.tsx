"use client";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@mailflare/plugin-sdk/host/design-system";
import { CardForm, type CardFormProps } from "./card-form";

export function CardDialog({ title, onClose, ...form }: { title: string; onClose: () => void } & Omit<CardFormProps, "onCancel" | "onCreated">) {
	return (
		<Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
			<DialogContent aria-describedby={undefined}>
				<DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
				<div className="pt-4"><CardForm {...form} onCreated={onClose} onCancel={onClose} /></div>
			</DialogContent>
		</Dialog>
	);
}
