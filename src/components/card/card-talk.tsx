"use client";

import type { InfiniteData } from "@tanstack/react-query";
import { useRef, useState, type ReactNode } from "react";
import { Alert, Button, confirmDestructive, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, IconButton, SkeletonRows, Textarea } from "@mailflare/plugin-sdk/ui";
import { AtSign } from "@mailflare/plugin-sdk/host/components/icons";
import type { Comment, Comments, History, HistoryEntry, Place } from "../../types";
import { useChanges, usePlankaList } from "../api";
import { formatMoment, handleOf, mentionsToPlanka, mentionsToText } from "../card-utils";
import { MemberAvatar } from "../member-avatar";
import { useStrings } from "../use-strings";
import { Markdown } from "./markdown";
import { useCard } from "./use-card";

type Editor = { initial?: string; submitLabel: string; isSending: boolean; onSend: (text: string, onDone: () => void) => void; onCancel?: () => void };

/** A comment being written. "@" and a name tells that person in Planka. */
function CommentEditor({ initial = "", submitLabel, isSending, onSend, onCancel }: Editor) {
	const t = useStrings();
	const { board } = useCard();
	const [text, setText] = useState(initial);
	const field = useRef<HTMLTextAreaElement>(null);
	const canSend = !!text.trim() && !isSending;

	function mention(name: string) {
		const { selectionStart: start, selectionEnd: end } = field.current!;
		const gap = start && !/\s$/.test(text.slice(0, start)) ? " " : "";
		setText(`${text.slice(0, start)}${gap}@${name} ${text.slice(end)}`);
	}
	const send = () => onSend(mentionsToPlanka(text.trim(), board.members), () => setText(""));

	return (
		<div className="space-y-2">
			<Textarea
				ref={field}
				rows={onCancel ? 3 : 1}
				data-unsaved={text.trim() !== initial.trim() || undefined}
				data-escapes={onCancel ? "" : undefined}
				aria-label={t("comment")}
				placeholder={t("writeComment")}
				value={text}
				onChange={(event) => setText(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && canSend) send();
					if (event.key === "Escape") onCancel?.();
				}}
				className="field-sizing-content max-h-[40dvh] min-h-10"
			/>
			{(onCancel || text) && (
				<div className="flex items-center gap-2">
					<Button type="button" size="sm" disabled={!canSend} onClick={send}>{submitLabel}</Button>
					{onCancel && <Button type="button" size="sm" variant="ghost" onClick={onCancel}>{t("cancel")}</Button>}
					<DropdownMenu>
						<DropdownMenuTrigger asChild><IconButton aria-label={t("mention")} className="ml-auto p-1.5"><AtSign className="h-4 w-4" /></IconButton></DropdownMenuTrigger>
						<DropdownMenuContent variant="raised" onCloseAutoFocus={(event) => { event.preventDefault(); field.current?.focus(); }}>
							{board.members.map((member) => <DropdownMenuItem key={member.id} icon={<MemberAvatar member={member} className="h-5 w-5" />} onSelect={() => mention(handleOf(member))}>{member.name}</DropdownMenuItem>)}
						</DropdownMenuContent>
					</DropdownMenu>
				</div>
			)}
		</div>
	);
}

function CommentRow({ comment, changes }: { comment: Comment; changes: ReturnType<typeof useChanges<InfiniteData<Comments>>> }) {
	const t = useStrings();
	const { board, summary, isStored } = useCard();
	const [isEditing, setEditing] = useState(false);
	const isMine = comment.userId === board.userId && board.canComment && !isStored;
	const name = comment.userName ?? t("someone");
	const edit = (change: (current: Comment) => Comment | null) => (data: InfiniteData<Comments>) => ({ ...data, pages: data.pages.map((page) => ({ ...page, items: page.items.flatMap((entry) => (entry.id === comment.id ? change(entry) ?? [] : [entry])) })) });

	async function remove() {
		if (await confirmDestructive({ title: t("deleteCommentTitle"), message: t("deleteCommentMessage"), confirmLabel: t("delete") })) changes.mutate({ path: `comments/${comment.id}`, method: "DELETE", preview: edit(() => null) });
	}
	function save(text: string) {
		changes.mutate({ path: `comments/${comment.id}`, method: "PATCH", body: { text }, preview: edit((current) => ({ ...current, text, isEdited: true })) });
		setEditing(false);
	}

	return (
		<li className="flex gap-3">
			<MemberAvatar member={{ id: comment.userId ?? name, name }} className="h-8 w-8 text-xs" />
			<div className="min-w-0 flex-1 space-y-1">
				<p className="text-xs text-fg-muted"><span className="pr-1.5 text-sm font-medium text-fg" aria-hidden="true">{name}</span>{formatMoment(comment.at)}{comment.isEdited && ` · ${t("edited")}`}</p>
				{isEditing ? <CommentEditor initial={mentionsToText(comment.text)} submitLabel={t("save")} isSending={false} onSend={save} onCancel={() => setEditing(false)} /> : <Markdown text={comment.text} />}
				{!isEditing && (isMine || (summary?.isManager && !isStored)) && (
					<div className="-ml-2 flex">
						{isMine && <Button type="button" variant="ghost" size="sm" className="h-6 text-fg-muted" onClick={() => setEditing(true)}>{t("edit")}</Button>}
						<Button type="button" variant="ghost" size="sm" className="h-6 text-fg-muted" onClick={() => void remove()}>{t("delete")}</Button>
					</div>
				)}
			</div>
		</li>
	);
}

function CommentList() {
	const t = useStrings();
	const { card, board, isStored } = useCard();
	const path = `cards/${card.id}/comments`;
	const comments = usePlankaList<Comments>(path, { live: true });
	const changes = useChanges<InfiniteData<Comments>>(path);
	const send = (text: string, onDone: () => void) => changes.mutate({ path, method: "POST", body: { text }, onDone });
	return (
		<div className="space-y-4">
			{board.canComment && !isStored && <CommentEditor submitLabel={t("send")} isSending={changes.isPending} onSend={send} />}
			<LoadedList query={comments} empty={t("noComments")}>{(comment) => <CommentRow key={comment.id} comment={comment} changes={changes} />}</LoadedList>
		</div>
	);
}

function LoadedList<T extends { id: string }>({ query, empty, children }: { query: ReturnType<typeof usePlankaList<{ items: T[]; next: string | null }>>; empty: string; children: (item: T) => ReactNode }) {
	const t = useStrings();
	if (!query.data) return query.error ? <Alert tone="danger" role="alert">{query.error.message}</Alert> : <SkeletonRows count={2} />;
	const items = query.data.pages.flatMap((page) => page.items);
	if (!items.length) return <p className="text-sm text-fg-muted">{empty}</p>;
	return (
		<>
			<ul className="space-y-4">{items.map(children)}</ul>
			{query.hasNextPage && <Button type="button" variant="outline" size="sm" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>{t("showOlder")}</Button>}
		</>
	);
}

function HistoryList() {
	const t = useStrings();
	const { card } = useCard();
	const history = usePlankaList<History>(`cards/${card.id}/history`, { fresh: true });
	const placeName = (place: Place) => place.name ?? t(`place.${place.type}`);
	function sentence(entry: HistoryEntry) {
		const user = entry.userName ?? t("someone");
		switch (entry.type) {
			case "created": return t("history.created", { user, list: placeName(entry.list) });
			case "moved": return t("history.moved", { user, from: placeName(entry.from), to: placeName(entry.to) });
			case "added": case "removed": return t(`history.${entry.type}`, { user, member: entry.member });
			case "completed": case "reopened": return t(`history.${entry.type}`, { user, task: entry.task });
			default: return t(`history.${entry.type}`, { user });
		}
	}
	return <LoadedList query={history} empty={t("noHistory")}>{(entry) => <li key={entry.id} className="text-sm text-fg-body">{sentence(entry)}<span className="block text-xs text-fg-muted">{formatMoment(entry.at)}</span></li>}</LoadedList>;
}

/** What people said about the card, and what happened to it. */
export function CardTalk() {
	const t = useStrings();
	const [tab, setTab] = useState<"comments" | "history">("comments");
	return (
		<section>
			<div role="group" aria-label={t("talk")} className="flex gap-1 pb-3">
				{(["comments", "history"] as const).map((name) => <Button key={name} type="button" variant={tab === name ? "secondary" : "ghost"} size="sm" aria-pressed={tab === name} onClick={() => setTab(name)}>{t(name === "comments" ? "commentsTitle" : "historyTitle")}</Button>)}
			</div>
			{tab === "comments" ? <CommentList /> : <HistoryList />}
		</section>
	);
}
