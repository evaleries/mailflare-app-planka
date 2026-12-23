import type { CSSProperties } from "react";
import { cn } from "@mailflare/plugin-sdk/ui";
import colors from "../label-colors.json";
import type { Label } from "../types";

export const LABEL_COLORS = Object.keys(colors);
const FALLBACK = "#69655a";
export const colorName = (color: string) => color.replace("-", " ");

/** How bright a colour looks, from 0 to 1 (WCAG relative luminance). */
function luminance(hex: string): number {
	const [red, green, blue] = [1, 3, 5].map((start) => {
		const part = parseInt(hex.slice(start, start + 2), 16) / 255;
		return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** Planka's own colour, with dark or white text, whichever reads better on it. */
export function labelStyle(color: string): CSSProperties {
	const backgroundColor = (colors as Record<string, string>)[color] ?? FALLBACK;
	return { backgroundColor, color: luminance(backgroundColor) > 0.2 ? "#1a1a1a" : "#ffffff" };
}

export function LabelChip({ label, className }: { label: Label; className?: string }) {
	return (
		<span style={labelStyle(label.color)} className={cn("inline-flex h-5 max-w-full items-center rounded-md px-2 text-xs font-medium", !label.name && "w-10", className)}>
			{label.name ? <span className="truncate">{label.name}</span> : <span className="sr-only">{colorName(label.color)}</span>}
		</span>
	);
}
