"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { Button, cn, Textarea } from "@mailflare/plugin-sdk/ui";

type InlineTextProps = { value: string; label: string; maxLength: number; onSave: (value: string) => void; canEdit: boolean; className?: string };

/** Text that turns into a field when it is pressed. Enter and leaving the field save, Escape does not. */
export function InlineText({ value, label, maxLength, onSave, canEdit, className }: InlineTextProps) {
	const [draft, setDraft] = useState<string | null>(null);
	const isCancelled = useRef(false);
	/** Who works with the keyboard continues where they were. */
	const [returnsFocus, setReturnsFocus] = useState(false);

	function finish() {
		const text = draft?.trim();
		if (!isCancelled.current && text && text !== value) onSave(text);
		isCancelled.current = false;
		setDraft(null);
	}

	function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
		if (event.key !== "Enter" && event.key !== "Escape") return;
		event.preventDefault();
		isCancelled.current = event.key === "Escape";
		setReturnsFocus(true);
		event.currentTarget.blur();
	}

	if (!canEdit) return <span className={cn("block break-words", className)}>{value}</span>;
	if (draft === null) {
		return (
			<Button type="button" variant="ghost" autoFocus={returnsFocus} aria-label={`${label}: ${value}`} onClick={() => { setReturnsFocus(false); setDraft(value); }} className={cn("-mx-1.5 h-auto min-w-0 max-w-full cursor-text justify-start whitespace-normal rounded-md px-1.5 py-0.5 text-left font-normal", className)}>
				<span className="min-w-0 break-words">{value}</span>
			</Button>
		);
	}
	return (
		<Textarea
			autoFocus
			data-escapes
			rows={1}
			aria-label={label}
			value={draft}
			maxLength={maxLength}
			onChange={(event) => setDraft(event.target.value)}
			onFocus={(event) => event.target.setSelectionRange(event.target.value.length, event.target.value.length)}
			onBlur={finish}
			onKeyDown={onKeyDown}
			className={cn("-mx-1.5 field-sizing-content min-h-0 w-full resize-none px-1.5 py-0.5", className)}
		/>
	);
}
