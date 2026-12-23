import { formatUserDate } from "@mailflare/plugin-sdk/ui";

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

export const isOverdue = (card: { dueDate: string | null; done: boolean }) => !card.done && !!card.dueDate && Date.parse(card.dueDate) < Date.now();

/** A day has no time in the form. Noon keeps it the same day for everyone nearby, and is what Planka itself uses. */
export const dayToIso = (day: string) => (day ? new Date(`${day}T12:00:00`).toISOString() : null);

export function isoToDay(iso: string | null): string {
	if (!iso) return "";
	const date = new Date(iso);
	return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
}
