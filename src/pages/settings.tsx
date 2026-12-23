"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Alert, Badge, Button, confirmDestructive, confirmDialog, Field, Input, Panel, SectionHeading, Select, SkeletonRows, Table } from "@mailflare/plugin-sdk/host/design-system";
import { api, ApiError, plankaKey, usePlanka } from "../components/api";
import { useStrings } from "../components/use-strings";
import type { AdminOverview, AdminPerson } from "../types";

function ConnectionForm({ url, onDone }: { url: string; onDone: (overview: AdminOverview) => void }) {
	const t = useStrings();
	const [address, setAddress] = useState(url);
	const [key, setKey] = useState("");
	const connect = useMutation({ mutationFn: () => api<AdminOverview>("admin/connection", "PUT", { url: address, key }), onSuccess: onDone });

	function submit(event: FormEvent) {
		event.preventDefault();
		connect.mutate();
	}

	return (
		<form className="space-y-4" onSubmit={submit}>
			<Field label={t("admin.url")} htmlFor="planka-url"><Input id="planka-url" type="url" value={address} placeholder="https://planka.example.com" onChange={(event) => setAddress(event.target.value)} required /></Field>
			<Field label={t("admin.key")} htmlFor="planka-key" hint={t("admin.keyHint")}><Input id="planka-key" type="password" autoComplete="off" value={key} onChange={(event) => setKey(event.target.value)} required /></Field>
			{connect.error && <Alert tone="danger" role="alert">{connect.error.message}</Alert>}
			<Button type="submit" disabled={connect.isPending}>{t(connect.isPending ? "admin.connecting" : "admin.connect")}</Button>
		</form>
	);
}

const STATE_BADGE = { connected: "success", key_exists: "warning", none: "secondary", available: "outline", connecting: "outline", off: "outline" } as const;

function PersonRow({ person, overview, onDone }: { person: AdminPerson; overview: AdminOverview; onDone: (overview: AdminOverview) => void }) {
	const t = useStrings();
	const link = useMutation({ mutationFn: (choice: { plankaUserId: string; replace: boolean }) => api<AdminOverview>(`admin/people/${encodeURIComponent(person.id)}`, "PUT", choice), onSuccess: onDone });

	async function askReplace(plankaUserId: string) {
		if (await confirmDialog({ title: t("replaceKeyTitle"), message: t("replaceKeyMessage"), confirmLabel: t("replaceKey") })) link.mutate({ plankaUserId, replace: true });
	}

	return (
		<tr>
			<td><span className="block font-medium text-fg">{person.name}</span><span className="text-fg-muted">{person.email}</span></td>
			<td>
				<Select aria-label={t("admin.accountOf", { name: person.name })} value={person.plankaUserId ?? ""} placeholder={t("admin.choose")} disabled={link.isPending} onChange={(event) => link.mutate({ plankaUserId: event.target.value, replace: false })}>
					{overview.accounts.map((account) => <option key={account.id} value={account.id}>{`${account.name} (${account.email})`}</option>)}
				</Select>
				{link.error && <p role="alert" className="pt-1 text-sm text-danger">{link.error.message}</p>}
			</td>
			<td>
				<div className="flex flex-wrap items-center gap-2">
					<Badge variant={STATE_BADGE[person.state]}>{t(`admin.state.${person.state}`)}</Badge>
					{person.state === "key_exists" && person.plankaUserId && <Button type="button" variant="outline" size="sm" disabled={link.isPending} onClick={() => void askReplace(person.plankaUserId!)}>{t("replaceKey")}</Button>}
				</div>
			</td>
		</tr>
	);
}

/** Admin → Updates → Planka → Settings: the one connection, and who is who. */
export default function PlankaSettings() {
	const t = useStrings();
	const queryClient = useQueryClient();
	const [changing, setChanging] = useState(false);
	const admin = usePlanka<AdminOverview>("admin", { fresh: true });
	const disconnect = useMutation({ mutationFn: () => api<{ keysLeft: number }>("admin/connection", "DELETE"), onSuccess: () => queryClient.invalidateQueries({ queryKey: ["planka"] }) });
	const overview = admin.data;
	const connection = overview?.connection;
	// This screen opens even while the app is off, and then nothing answers here.
	const isOff = admin.error instanceof ApiError && admin.error.status === 404;

	function show(next: AdminOverview) {
		setChanging(false);
		disconnect.reset();
		queryClient.setQueryData(plankaKey("admin"), next);
	}

	async function askDisconnect() {
		if (await confirmDestructive({ title: t("admin.disconnectTitle"), message: t("admin.disconnectMessage"), confirmLabel: t("admin.disconnect") })) disconnect.mutate();
	}

	return (
		<div className="space-y-6">
			<p className="text-sm text-fg-muted">{t("admin.about")}</p>
			{admin.isPending && <SkeletonRows count={3} />}
			{admin.isError && <Alert tone={isOff ? "warning" : "danger"} role="alert">{isOff ? t("admin.off") : admin.error.message}</Alert>}
			{disconnect.error && <Alert tone="danger" role="alert">{disconnect.error.message}</Alert>}
			{disconnect.data && <Alert tone={disconnect.data.keysLeft ? "warning" : "success"} role="status">{disconnect.data.keysLeft ? t("admin.keysLeft", { count: disconnect.data.keysLeft }) : t("admin.disconnected")}</Alert>}
			{overview?.problem && <Alert tone="warning" role="alert">{overview.problem}</Alert>}
			{overview && (
				<Panel className="space-y-4">
					<SectionHeading title={t("admin.connection")} description={connection ? t("admin.connectedAs", connection) : undefined} />
					{(!connection || changing || overview.problem) && <ConnectionForm key={connection?.url} url={connection?.url ?? ""} onDone={show} />}
					{connection && (
						<div className="flex flex-wrap gap-2">
							{!changing && !overview.problem && <Button type="button" variant="outline" onClick={() => setChanging(true)}>{t("admin.changeKey")}</Button>}
							<Button type="button" variant="ghost" disabled={disconnect.isPending} onClick={() => void askDisconnect()}>{t("admin.disconnect")}</Button>
						</div>
					)}
				</Panel>
			)}
			{overview && connection && !overview.problem && (
				<div className="space-y-3">
					<SectionHeading title={t("admin.people")} description={t("admin.peopleHint")} />
					<Table>
						<thead><tr><th>{t("admin.person")}</th><th>{t("admin.account")}</th><th>{t("admin.status")}</th></tr></thead>
						<tbody>{overview.people.map((person) => <PersonRow key={person.id} person={person} overview={overview} onDone={show} />)}</tbody>
					</Table>
				</div>
			)}
		</div>
	);
}
