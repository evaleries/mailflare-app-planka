"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Alert, Button, PageHeader, Panel, SkeletonRows } from "@mailflare/plugin-sdk/host/design-system";
import { api } from "../components/api";
import { CardForm } from "../components/card-form";
import { useStrings } from "../components/use-strings";
import type { CardDraft } from "../types";

/** A card the assistant proposed, for the person to check, place and create. */
export default function NewCardPage() {
	const t = useStrings();
	const draftId = useSearchParams().get("draft") ?? "";
	const [created, setCreated] = useState<{ url: string } | null>(null);
	const draft = useQuery({ queryKey: ["planka", "draft", draftId], queryFn: () => api<CardDraft>(`drafts/${encodeURIComponent(draftId)}`), enabled: !!draftId });

	return (
		<div className="mx-auto max-w-2xl px-4 pb-8">
			<PageHeader title={t("newCard")} />
			{created && (
				<div className="space-y-4">
					<Alert tone="success" role="status">{t("created")}</Alert>
					<div className="flex gap-2">
						<Button asChild><a href={created.url} target="_blank" rel="noopener noreferrer">{t("openCard")}</a></Button>
						<Button asChild variant="ghost"><Link href="/planka">{t("backToBoards")}</Link></Button>
					</div>
				</div>
			)}
			{!created && draft.isError && <Alert tone="danger" role="alert">{draft.error.message}</Alert>}
			{!created && draftId && draft.isPending && <SkeletonRows count={3} />}
			{!created && (draft.data || !draftId) && <Panel><CardForm initial={draft.data} messageId={draft.data?.messageId} onCreated={setCreated} /></Panel>}
		</div>
	);
}
