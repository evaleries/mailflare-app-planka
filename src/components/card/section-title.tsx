import type { ReactNode } from "react";

/** A heading in the card window, with what can be done there on the right. */
export function SectionTitle({ title, children }: { title: string; children?: ReactNode }) {
	return (
		<div className="flex min-h-8 items-center justify-between gap-2 pb-1">
			<h3 className="text-sm font-semibold text-fg">{title}</h3>
			{children}
		</div>
	);
}
