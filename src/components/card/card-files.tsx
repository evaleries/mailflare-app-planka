"use client";

import { useRef, useState } from "react";
import { Button, confirmDestructive, Dialog, DialogContent, DialogHeader, DialogTitle, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Field, IconButton, Input, Spinner } from "@mailflare/plugin-sdk/ui";
import { Download, ExternalLink, File, Image as ImageIcon, ImagePlus, Link2, MoreHorizontal, Pencil, Plus, Trash2, Upload } from "@mailflare/plugin-sdk/host/components/icons";
import type { CardFile } from "../../types";
import { formatMoment, formatSize } from "../card-utils";
import { useStrings } from "../use-strings";
import { FormDialog } from "./form-dialog";
import { SectionTitle } from "./section-title";
import { useCard } from "./use-card";

type StoredFile = Extract<CardFile, { type: "file" }>;

/** The file itself, large. What a browser cannot show safely is never offered here (server/files.ts). */
function FileViewer({ file, onClose }: { file: StoredFile; onClose: () => void }) {
	const t = useStrings();
	return (
		<Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
			<DialogContent
				aria-describedby={undefined}
				// Inside the frame of a page Escape would not reach this window.
				onOpenAutoFocus={(event) => { event.preventDefault(); (event.currentTarget as HTMLElement).focus(); }}
				className="flex h-[calc(100dvh-2rem)] w-[min(1200px,calc(100vw-32px))] flex-col overflow-hidden p-0 outline-none"
			>
				<DialogHeader className="mb-0 flex items-center gap-3 space-y-0 py-3 pl-5 pr-14">
					<DialogTitle className="min-w-0 flex-1 truncate text-base">{file.name}</DialogTitle>
					<Button asChild variant="ghost" size="sm" className="gap-1.5"><a href={`${file.address}?download=1`} download={file.fileName}><Download className="h-4 w-4" />{t("download")}</a></Button>
				</DialogHeader>
				<div className="flex min-h-0 flex-1 items-center justify-center bg-surface-muted">
					{file.shows === "image" && <img src={file.address} alt={file.name} className="max-h-full max-w-full object-contain" />}
					{/* A page brings its own colours, made for a light background. */}
					{file.shows === "page" && <iframe src={file.address} title={file.name} className="h-full w-full scheme-light" />}
					{file.shows === "video" && <video src={file.address} controls className="max-h-full max-w-full"><track kind="captions" /></video>}
					{file.shows === "audio" && <audio src={file.address} controls><track kind="captions" /></audio>}
				</div>
			</DialogContent>
		</Dialog>
	);
}

function LinkDialog({ onClose }: { onClose: () => void }) {
	const t = useStrings();
	const { card, change } = useCard();
	const [url, setUrl] = useState("");
	const [name, setName] = useState("");
	const save = () => change({ path: `cards/${card.id}/links`, method: "POST", body: { url: url.trim(), name: (name.trim() || url.trim()).slice(0, 128) } });
	return (
		<FormDialog title={t("addLink")} submitLabel={t("add")} canSubmit={/^https?:\/\/\S+$/i.test(url.trim())} onSubmit={save} onClose={onClose}>
			<Field label={t("linkUrl")} htmlFor="planka-link-url"><Input id="planka-link-url" type="url" autoFocus value={url} maxLength={2048} placeholder="https://" onChange={(event) => setUrl(event.target.value)} required /></Field>
			<Field label={t("linkName")} htmlFor="planka-link-name" hint={t("optional")}><Input id="planka-link-name" value={name} maxLength={128} onChange={(event) => setName(event.target.value)} /></Field>
		</FormDialog>
	);
}

function FileRow({ file, onOpen }: { file: CardFile; onOpen: (file: StoredFile) => void }) {
	const t = useStrings();
	const { card, canEdit, change, update, askName } = useCard();
	const isCover = card.coverId === file.id;
	const stored = file.type === "file" ? file : null;
	const name = "block max-w-full truncate text-left text-sm font-medium text-fg hover:underline";

	async function remove() {
		if (!(await confirmDestructive({ title: t("deleteFileTitle", { name: file.name }), message: t("deleteFileMessage"), confirmLabel: t("delete") }))) return;
		change({ path: `files/${file.id}`, method: "DELETE", preview: (current) => ({ ...current, files: current.files.filter((entry) => entry.id !== file.id) }) });
	}
	const rename = () => askName({ title: t("rename"), label: t("name"), initial: file.name, onSave: (next) => change({ path: `files/${file.id}`, method: "PATCH", body: { name: next }, preview: (current) => ({ ...current, files: current.files.map((entry) => (entry.id === file.id ? { ...entry, name: next } : entry)) }) }) });

	return (
		<li className="flex items-center gap-3">
			<span aria-hidden="true" className="flex h-12 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-surface-muted text-fg-muted">
				{stored?.thumbnail ? <img src={stored.thumbnail} alt="" loading="lazy" className="h-full w-full object-cover" /> : stored ? <File className="h-5 w-5" /> : <Link2 className="h-5 w-5" />}
			</span>
			<div className="min-w-0 flex-1">
				{file.type === "link" && <a href={file.url} target="_blank" rel="noopener noreferrer" className={name}>{file.name}</a>}
				{stored && (stored.shows
					? <Button type="button" variant="ghost" className={`h-auto rounded-none p-0 hover:bg-transparent ${name}`} onClick={() => onOpen(stored)}>{file.name}</Button>
					: <a href={`${stored.address}?download=1`} download={stored.fileName} className={name}>{file.name}</a>)}
				<p className="truncate text-xs text-fg-muted">{[file.type === "link" ? new URL(file.url).host : formatSize(file.size), formatMoment(file.createdAt), isCover && t("isCover")].filter(Boolean).join(" · ")}</p>
			</div>
			<DropdownMenu>
				<DropdownMenuTrigger asChild><IconButton aria-label={t("fileMenu", { name: file.name })} className="p-1.5"><MoreHorizontal className="h-4 w-4" /></IconButton></DropdownMenuTrigger>
				<DropdownMenuContent variant="raised">
					{stored && <DropdownMenuItem icon={<Download className="h-4 w-4" />} onSelect={() => { const link = document.createElement("a"); link.href = `${stored.address}?download=1`; link.download = stored.fileName; link.click(); }}>{t("download")}</DropdownMenuItem>}
					{file.type === "link" && <DropdownMenuItem icon={<ExternalLink className="h-4 w-4" />} onSelect={() => window.open(file.url, "_blank", "noopener,noreferrer")}>{t("open")}</DropdownMenuItem>}
					{canEdit && stored?.thumbnail && <DropdownMenuItem icon={isCover ? <ImageIcon className="h-4 w-4" /> : <ImagePlus className="h-4 w-4" />} onSelect={() => update({ coverId: isCover ? null : file.id })}>{t(isCover ? "removeCover" : "makeCover")}</DropdownMenuItem>}
					{canEdit && <DropdownMenuItem icon={<Pencil className="h-4 w-4" />} onSelect={rename}>{t("rename")}</DropdownMenuItem>}
					{canEdit && <DropdownMenuSeparator />}
					{canEdit && <DropdownMenuItem destructive icon={<Trash2 className="h-4 w-4" />} onSelect={() => void remove()}>{t("delete")}</DropdownMenuItem>}
				</DropdownMenuContent>
			</DropdownMenu>
		</li>
	);
}

export function CardFiles() {
	const t = useStrings();
	const { card, canEdit, upload, uploading } = useCard();
	const picker = useRef<HTMLInputElement>(null);
	const [opened, setOpened] = useState<StoredFile | null>(null);
	const [isLinking, setLinking] = useState(false);
	if (!card.files.length && !canEdit) return null;
	return (
		<section>
			<SectionTitle title={t("files")}>
				{canEdit && (
					<DropdownMenu>
						<DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="sm" className="gap-1.5"><Plus className="h-4 w-4" />{t("add")}</Button></DropdownMenuTrigger>
						<DropdownMenuContent variant="raised">
							<DropdownMenuItem icon={<Upload className="h-4 w-4" />} onSelect={() => picker.current?.click()}>{t("uploadFile")}</DropdownMenuItem>
							<DropdownMenuItem icon={<Link2 className="h-4 w-4" />} onSelect={() => setLinking(true)}>{t("addLink")}</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>
				)}
			</SectionTitle>
			<Input ref={picker} type="file" multiple className="hidden" aria-label={t("uploadFile")} onChange={(event) => { upload([...(event.target.files ?? [])]); event.target.value = ""; }} />
			<ul className="space-y-2">
				{uploading.map((name, index) => <li key={index} className="flex items-center gap-3 text-sm text-fg-muted"><span className="flex h-12 w-16 shrink-0 items-center justify-center rounded-lg bg-surface-muted"><Spinner size="sm" /></span>{t("uploadingFile", { name })}</li>)}
				{card.files.map((file) => <FileRow key={file.id} file={file} onOpen={setOpened} />)}
			</ul>
			{!card.files.length && !uploading.length && <p className="text-sm text-fg-muted">{t("noFiles")}</p>}
			{opened && <FileViewer file={opened} onClose={() => setOpened(null)} />}
			{isLinking && <LinkDialog onClose={() => setLinking(false)} />}
		</section>
	);
}
