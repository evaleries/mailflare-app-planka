import toast from "react-hot-toast";
import { Button } from "@mailflare/plugin-sdk/ui";

/** Says what was done, with a way back for a few seconds. */
export function undoToast(message: string, undoLabel: string, onUndo: () => void): void {
	toast((shown) => (
		<span className="flex items-center gap-3">
			{message}
			<Button type="button" variant="ghost" size="sm" className="text-accent" onClick={() => { toast.dismiss(shown.id); onUndo(); }}>{undoLabel}</Button>
		</span>
	), { duration: 8000 });
}
