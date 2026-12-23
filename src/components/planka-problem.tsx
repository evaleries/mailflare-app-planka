"use client";

import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { Alert, Button, confirmDialog } from "@mailflare/plugin-sdk/host/design-system";
import { useCurrentUser } from "@mailflare/plugin-sdk/host/hooks/use-current-user";
import { api, ApiError } from "./api";
import { useStrings } from "./use-strings";

/** Why Planka cannot be shown, with the one thing this person can do about it. */
export function PlankaProblem({ error, onRetry }: { error: Error; onRetry: () => void }) {
	const t = useStrings();
	const user = useCurrentUser();
	const state = error instanceof ApiError ? error.state : null;
	const replace = useMutation({ mutationFn: () => api("replace-key", "POST"), onSuccess: onRetry });

	async function askReplace() {
		if (await confirmDialog({ title: t("replaceKeyTitle"), message: t("replaceKeyMessage"), confirmLabel: t("replaceKey") })) replace.mutate();
	}

	return (
		<div className="space-y-3">
			<Alert tone={state ? "warning" : "danger"} role="alert">{replace.error?.message ?? error.message}</Alert>
			{state === "off" && user?.isPrimaryAdmin && <Button asChild size="sm"><Link href="/updates/mailflare-app-planka/settings">{t("setUp")}</Link></Button>}
			{state === "key_exists" && <Button type="button" size="sm" disabled={replace.isPending} onClick={() => void askReplace()}>{t("replaceKey")}</Button>}
			{state !== "off" && state !== "key_exists" && <Button type="button" variant="outline" size="sm" onClick={onRetry}>{t("retry")}</Button>}
		</div>
	);
}
