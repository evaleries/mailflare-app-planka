import { useState, type DragEvent } from "react";

type Target = { listId: string; beforeId: string | null };

/**
 * Dragging items inside and between lists. It needs a mouse; menus offer the same moves to keyboards and touch screens.
 * Spread `item(id)` on what can be dragged and `list(id)` on what it can be dropped on.
 */
export function useSorting(onDrop: (itemId: string, listId: string, beforeId: string | null) => void) {
	const [dragged, setDragged] = useState<string | null>(null);
	const [target, setTarget] = useState<Target | null>(null);

	function stop() {
		setDragged(null);
		setTarget(null);
	}

	function findTarget(event: DragEvent<HTMLElement>, listId: string): Target {
		const items = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-sort-id]")].filter((element) => element.dataset.sortId !== dragged);
		const next = items.find((element) => {
			const box = element.getBoundingClientRect();
			return event.clientY < box.top + box.height / 2;
		});
		return { listId, beforeId: next?.dataset.sortId ?? null };
	}

	return {
		dragged,
		/** Where it would land now. */
		target,
		item: (id: string) => ({
			"data-sort-id": id,
			draggable: true,
			onDragStart: (event: DragEvent<HTMLElement>) => {
				// Selecting text in a field is no dragging.
				if (event.currentTarget.querySelector("input, textarea")?.matches(":focus")) return event.preventDefault();
				event.stopPropagation();
				event.dataTransfer.effectAllowed = "move";
				event.dataTransfer.setData("text/plain", "");
				setDragged(id);
			},
			onDragEnd: stop,
		}),
		list: (id: string) => ({
			onDragOver: (event: DragEvent<HTMLElement>) => {
				if (!dragged) return;
				event.preventDefault();
				const next = findTarget(event, id);
				if (next.listId !== target?.listId || next.beforeId !== target.beforeId) setTarget(next);
			},
			onDrop: (event: DragEvent<HTMLElement>) => {
				if (!dragged) return;
				event.preventDefault();
				const { beforeId } = findTarget(event, id);
				stop();
				onDrop(dragged, id, beforeId);
			},
		}),
	};
}
