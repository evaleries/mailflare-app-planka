"use client";

import type { ComponentProps } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Button, Checkbox, cn } from "@mailflare/plugin-sdk/ui";
import { useCard } from "./use-card";

type Node = { type: string; value?: string; children?: Node[] };

/** Planka shows every line break. Markdown itself wants two spaces before one. */
function keepLineBreaks() {
	const walk = (node: Node) => {
		node.children = node.children?.flatMap((child) => {
			if (child.type === "text") return child.value!.split("\n").flatMap((value, index) => (index ? [{ type: "break" }, { type: "text", value }] : [{ type: "text", value }]));
			walk(child);
			return [child];
		});
	};
	return walk;
}

const heading = (className: string): Components["h1"] => function Heading({ children }) {
	return <h4 className={cn("font-semibold text-fg", className)}>{children}</h4>;
};

/** The number behind an address of this Planka, such as a card's. */
function useOwnAddress(address: string | undefined, pattern: RegExp): string | undefined {
	const { card } = useCard();
	const plankaUrl = card.url.slice(0, card.url.lastIndexOf("/cards/"));
	return address?.startsWith(`${plankaUrl}/`) ? pattern.exec(address.slice(plankaUrl.length))?.[1] : undefined;
}

/** A card opens in this window, everything else in a new tab. Mentions are links that lead nowhere. */
function TextLink({ href, children }: ComponentProps<"a">) {
	const { openCard } = useCard();
	const cardId = useOwnAddress(href, /^\/cards\/(\d+)\/?$/);
	if (href?.startsWith("#")) return <span className="font-medium text-accent">{children}</span>;
	if (cardId) return <Button type="button" variant="ghost" className="h-auto whitespace-normal rounded-none px-0 text-left font-normal text-accent hover:bg-transparent hover:underline" onClick={() => openCard(cardId)}>{children}</Button>;
	return <a href={href} target="_blank" rel="noopener noreferrer" className="break-words text-accent hover:underline">{children}</a>;
}

/** Files of this Planka show. Any other address would learn who looks at the card, so it stays a link. */
function TextImage({ src, alt }: ComponentProps<"img">) {
	const address = typeof src === "string" ? src : undefined;
	const fileId = useOwnAddress(address, /^\/attachments\/(\d+)\/download\//);
	if (fileId) return <img src={`/api/planka/files/${fileId}`} alt={alt ?? ""} loading="lazy" className="max-h-96 max-w-full rounded-lg" />;
	return <a href={address} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">{alt || address}</a>;
}

const components: Components = {
	h1: heading("text-lg"),
	h2: heading("text-base"),
	h3: heading("text-sm"),
	h4: heading("text-sm"),
	h5: heading("text-sm"),
	h6: heading("text-sm"),
	ul: ({ children, className }) => <ul className={cn("space-y-1", className === "contains-task-list" ? "list-none" : "ml-5 list-disc")}>{children}</ul>,
	ol: ({ children, start }) => <ol start={start} className="ml-5 list-decimal space-y-1">{children}</ol>,
	input: ({ checked }) => <Checkbox checked={!!checked} disabled readOnly className="mr-2 align-text-bottom" />,
	blockquote: ({ children }) => <blockquote className="space-y-3 border-l-2 border-line pl-3 text-fg-muted">{children}</blockquote>,
	hr: () => <hr className="border-line" />,
	code: ({ children }) => <code className="rounded-md bg-surface-muted px-1 py-0.5 font-mono text-xs">{children}</code>,
	pre: ({ children }) => <pre className="overflow-x-auto rounded-lg bg-surface-muted p-3 font-mono text-xs [&>code]:p-0">{children}</pre>,
	table: ({ children }) => <div className="overflow-x-auto"><table className="border-collapse text-left">{children}</table></div>,
	th: ({ children }) => <th className="border border-line px-2 py-1 font-medium text-fg">{children}</th>,
	td: ({ children }) => <td className="border border-line px-2 py-1 align-top">{children}</td>,
	a: TextLink,
	img: TextImage,
};

/** Text from Planka: anyone on the board wrote it, or a stranger whose email became a card. Raw HTML is dropped. */
export function Markdown({ text }: { text: string }) {
	return (
		<div className="space-y-3 break-words text-sm text-fg-body">
			<ReactMarkdown remarkPlugins={[remarkGfm, keepLineBreaks]} skipHtml components={components}>{text.replace(/@\[(.*?)\]\(\d+\)/g, "[@$1](#)")}</ReactMarkdown>
		</div>
	);
}
