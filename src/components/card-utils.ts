import { formatUserDate } from "@mailflare/plugin-sdk/ui";
import { formatUserDateTimeLocal, parseUserDateTimeLocal } from "@mailflare/plugin-sdk/host/lib/time/utils";
import type { Board, BoardCard, Member, Stopwatch } from "../types";

const LAST_PLACE = "mailflare:planka:last-place";

export type Place = { boardId: string; listId: string | null };

/** The board and list used last in this browser, offered first the next time. */
export function readLastPlace(): Place | null {
	try {
		return JSON.parse(localStorage.getItem(LAST_PLACE) ?? "null") as Place | null;
	} catch {
		return null;
	}
}

export function saveLastPlace(place: Place): void {
	try {
		localStorage.setItem(LAST_PLACE, JSON.stringify(place));
	} catch {
		// Private windows may refuse; the first board is offered then.
	}
}

export const formatDue = (dueDate: string) => formatUserDate(dueDate, { month: "short", day: "numeric" });
export const formatMoment = (moment: string) => formatUserDate(moment, { dateStyle: "medium", timeStyle: "short" });

export const isOverdue = (card: { dueDate: string | null; done: boolean }) => !card.done && !!card.dueDate && Date.parse(card.dueDate) < Date.now();

/** What a date field with a time shows, in the time zone the person chose in Mailflare. */
export const isoToMoment = (iso: string) => formatUserDateTimeLocal(new Date(iso));
export const momentToIso = (moment: string) => parseUserDateTimeLocal(moment)?.toISOString() ?? null;
/** A day has no time in the form for new cards. Noon keeps it the same day for everyone nearby, and is what Planka itself uses. */
export const dayToIso = (day: string) => momentToIso(`${day}T12:00`);
export const isoToDay = (iso: string | null) => (iso ? isoToMoment(iso).slice(0, 10) : "");

/** Whether a card has every word of a search in its name, labels, members or fields. */
export function matchesSearch(card: BoardCard, board: Board, search: string): boolean {
	const words = search.toLowerCase().split(/\s+/).filter(Boolean);
	if (!words.length) return true;
	const names = [...board.labels.filter((label) => card.labels.includes(label.id)), ...board.members.filter((member) => card.members.includes(member.id))].map((entry) => entry.name);
	const text = [card.name, ...names, ...card.fields].join(" ").toLowerCase();
	return words.every((word) => text.includes(word));
}

const POSITION_GAP = 65_536;

/** The position between two neighbours. Planka makes room when there is none left. */
export function positionAt(items: { position: number | null }[], index: number): number {
	const before = items[index - 1]?.position ?? 0;
	const after = items[index]?.position ?? null;
	return after === null ? before + POSITION_GAP : (before + after) / 2;
}
export const positionAtEnd = (items: { position: number | null }[]) => positionAt(items, items.length);

/** The same items with one of them before another, or at the end. */
export function moveBefore<T extends { id: string; position: number | null }>(items: T[], item: T, beforeId: string | null): T[] {
	const others = items.filter((other) => other.id !== item.id);
	const found = others.findIndex((other) => other.id === beforeId);
	const index = found < 0 ? others.length : found;
	return others.toSpliced(index, 0, { ...item, position: positionAt(others, index) });
}

/** The board after a card was put into a list, and the position it got there. */
export function moveOnBoard(board: Board, cardId: string, listId: string, beforeId: string | null): { board: Board; card: BoardCard } | null {
	const from = board.lists.find((list) => list.cards.some((entry) => entry.id === cardId));
	const card = from?.cards.find((entry) => entry.id === cardId);
	if (!card) return null;
	const lists = board.lists.map((list) => {
		if (list.id === listId) return { ...list, cards: moveBefore(list.cards, card, beforeId) };
		return list === from ? { ...list, cards: list.cards.filter((entry) => entry.id !== cardId) } : list;
	});
	return { board: { ...board, lists }, card: lists.find((list) => list.id === listId)!.cards.find((entry) => entry.id === cardId)! };
}

export const secondsOf = ({ startedAt, total }: Stopwatch, now = Date.now()) => total + (startedAt ? Math.max(Math.floor((now - Date.parse(startedAt)) / 1000), 0) : 0);
export const toggleStopwatch = (stopwatch: Stopwatch | null): Stopwatch => (stopwatch?.startedAt ? { startedAt: null, total: secondsOf(stopwatch) } : { startedAt: new Date().toISOString(), total: stopwatch?.total ?? 0 });

export function formatSeconds(seconds: number): string {
	const [minutes, rest] = [Math.floor(seconds / 60) % 60, seconds % 60].map((part) => String(part).padStart(2, "0"));
	return `${Math.floor(seconds / 3600)}:${minutes}:${rest}`;
}

const SIZES = ["B", "KB", "MB", "GB"];
export function formatSize(bytes: number): string {
	const step = Math.min(Math.floor(Math.log2(Math.max(bytes, 1)) / 10), SIZES.length - 1);
	return `${(bytes / 1024 ** step).toFixed(step && bytes / 1024 ** step < 10 ? 1 : 0)} ${SIZES[step]}`;
}

/** How a person is called after an @. Not everyone has a user name in Planka. */
export const handleOf = (member: Member) => member.username ?? member.name;
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Planka tells people that they were mentioned when the text has their id, as in `@[eva](1234)`. */
export function mentionsToPlanka(text: string, members: Member[]): string {
	// Longer names first, so that "@Eva Berg" is not taken for "@Eva".
	const known = members.map((member) => ({ id: member.id, handle: handleOf(member) })).sort((a, b) => b.handle.length - a.handle.length);
	if (!known.length) return text;
	const names = new RegExp(`(^|[^\\w@.])@(${known.map(({ handle }) => escaped(handle)).join("|")})(?![\\w[])`, "gi");
	return text.replace(names, (_match, before: string, name: string) => {
		const { id, handle } = known.find((entry) => entry.handle.toLowerCase() === name.toLowerCase())!;
		return `${before}@[${handle}](${id})`;
	});
}
export const mentionsToText = (text: string) => text.replace(/@\[(.*?)\]\(\d+\)/g, "@$1");
