"use client";

import { useState, type ReactNode } from "react";
import { Badge, Button, Checkbox, cn, DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Field, IconButton, Input } from "@mailflare/plugin-sdk/ui";
import { Pause, Pencil, Play, Plus } from "@mailflare/plugin-sdk/host/components/icons";
import type { Card } from "../../types";
import { formatMoment, isOverdue, isoToMoment, momentToIso, secondsOf, toggleStopwatch } from "../card-utils";
import { LabelChip } from "../label-chip";
import { MemberAvatar } from "../member-avatar";
import { StopwatchTime } from "../stopwatch-time";
import { useStrings } from "../use-strings";
import { FormDialog } from "./form-dialog";
import { LabelsDialog } from "./labels-dialog";
import { SectionTitle } from "./section-title";
import { useCard } from "./use-card";

type Choice = { id: string; text: string; content: ReactNode };

/** Chooses several of a few things. The menu stays open until all are chosen. */
function PickMenu({ label, choices, chosen, onToggle, children }: { label: string; choices: Choice[]; chosen: string[]; onToggle: (id: string, isOn: boolean) => void; children?: ReactNode }) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild><IconButton aria-label={label} className="p-1.5"><Plus className="h-4 w-4" /></IconButton></DropdownMenuTrigger>
			<DropdownMenuContent variant="raised">
				{choices.map(({ id, text, content }) => (
					<DropdownMenuCheckboxItem key={id} textValue={text} checked={chosen.includes(id)} onCheckedChange={(isOn) => onToggle(id, isOn)} onSelect={(event) => event.preventDefault()}>
						<span className="flex min-w-0 items-center gap-2">{content}</span>
					</DropdownMenuCheckboxItem>
				))}
				{children}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** Puts members or labels on the card, or takes them off. */
function useToggle(kind: "members" | "labels") {
	const { card, change } = useCard();
	return (id: string, isOn: boolean) => change({
		path: `cards/${card.id}/${kind}/${id}`,
		method: isOn ? "PUT" : "DELETE",
		preview: (current) => ({ ...current, [kind]: isOn ? [...current[kind], id] : current[kind].filter((other) => other !== id) }),
	});
}

function Members() {
	const t = useStrings();
	const { card, board, canEdit } = useCard();
	const toggle = useToggle("members");
	const members = board.members.filter((member) => card.members.includes(member.id));
	if (!members.length && !canEdit) return null;
	return (
		<section>
			<SectionTitle title={t("members")}>
				{canEdit && <PickMenu label={t("changeMembers")} chosen={card.members} onToggle={toggle} choices={board.members.map((member) => ({ id: member.id, text: member.name, content: <><MemberAvatar member={member} /><span className="truncate">{member.name}</span></> }))} />}
			</SectionTitle>
			<ul className="space-y-1.5">
				{members.map((member) => <li key={member.id} className="flex items-center gap-2 text-sm text-fg-body"><MemberAvatar member={member} /><span className="truncate" aria-hidden="true">{member.name}</span></li>)}
			</ul>
			{!members.length && <p className="text-sm text-fg-muted">{t("noMembers")}</p>}
		</section>
	);
}

function Labels() {
	const t = useStrings();
	const { card, board, canEdit } = useCard();
	const toggle = useToggle("labels");
	const [isManaging, setManaging] = useState(false);
	const labels = board.labels.filter((label) => card.labels.includes(label.id));
	if (!labels.length && !canEdit) return null;
	return (
		<section>
			<SectionTitle title={t("labels")}>
				{canEdit && (
					<PickMenu label={t("changeLabels")} chosen={card.labels} onToggle={toggle} choices={board.labels.map((label) => ({ id: label.id, text: label.name ?? label.color, content: <LabelChip label={label} /> }))}>
						{board.labels.length > 0 && <DropdownMenuSeparator />}
						<DropdownMenuItem icon={<Pencil className="h-4 w-4" />} onSelect={() => setManaging(true)}>{t("editLabels")}</DropdownMenuItem>
					</PickMenu>
				)}
			</SectionTitle>
			{labels.length > 0 ? <div className="flex flex-wrap gap-1.5">{labels.map((label) => <LabelChip key={label.id} label={label} />)}</div> : <p className="text-sm text-fg-muted">{t("noLabels")}</p>}
			{isManaging && <LabelsDialog onAdd={(id) => toggle(id, true)} onClose={() => setManaging(false)} />}
		</section>
	);
}

const DAY_MS = 86_400_000;

function dueState(card: Card): "done" | "overdue" | "soon" | null {
	if (card.isDueDone) return "done";
	if (!card.dueDate || card.isClosed) return null;
	if (isOverdue({ dueDate: card.dueDate, done: false })) return "overdue";
	return Date.parse(card.dueDate) - Date.now() < DAY_MS ? "soon" : null;
}

/** Tomorrow at noon, for a card that has no due date yet. */
const suggestedDue = () => isoToMoment(new Date(Date.now() + DAY_MS).toISOString()).replace(/T.*/, "T12:00");

function DueDate() {
	const t = useStrings();
	const { card, canEdit, update } = useCard();
	const [moment, setMoment] = useState<string | null>(null);
	const state = dueState(card);
	if (!card.dueDate && !canEdit) return null;
	return (
		<section>
			<SectionTitle title={t("dueDate")}>
				{canEdit && <IconButton aria-label={t("changeDue")} className="p-1.5" onClick={() => setMoment(card.dueDate ? isoToMoment(card.dueDate) : suggestedDue())}>{card.dueDate ? <Pencil className="h-4 w-4" /> : <Plus className="h-4 w-4" />}</IconButton>}
			</SectionTitle>
			{card.dueDate ? (
				<div className="flex flex-wrap items-center gap-2 text-sm text-fg-body">
					<label className="flex items-center gap-2">
						{canEdit && !card.isClosed && <Checkbox aria-label={t("dueDone")} checked={card.isDueDone} onChange={(event) => update({ isDueDone: event.target.checked })} />}
						{formatMoment(card.dueDate)}
					</label>
					{state && <Badge variant={state === "done" ? "success" : "warning"}>{t(`due.${state}`)}</Badge>}
				</div>
			) : <p className="text-sm text-fg-muted">{t("noDue")}</p>}
			{moment !== null && (
				<FormDialog title={t("dueDate")} canSubmit={!!momentToIso(moment)} onClose={() => setMoment(null)} onSubmit={() => update({ dueDate: momentToIso(moment) })} onRemove={card.dueDate ? () => update({ dueDate: null, isDueDone: false }) : undefined}>
					<Field label={t("dueAt")} htmlFor="planka-due-at"><Input id="planka-due-at" type="datetime-local" autoFocus value={moment} onChange={(event) => setMoment(event.target.value)} required /></Field>
				</FormDialog>
			)}
		</section>
	);
}

function StopwatchDialog({ onClose }: { onClose: () => void }) {
	const t = useStrings();
	const { card, update } = useCard();
	const [parts, setParts] = useState(() => {
		const seconds = card.stopwatch ? secondsOf(card.stopwatch) : 0;
		return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(String);
	});
	const total = parts.reduce((sum, part) => sum * 60 + Number(part), 0);
	return (
		<FormDialog title={t("stopwatch")} onClose={onClose} onSubmit={() => update({ stopwatch: { total, startedAt: card.stopwatch?.startedAt ? new Date().toISOString() : null } })} onRemove={card.stopwatch ? () => update({ stopwatch: null }) : undefined}>
			<div className="grid grid-cols-3 gap-3">
				{["hours", "minutes", "seconds"].map((unit, index) => (
					<Field key={unit} label={t(unit)} htmlFor={`planka-${unit}`}>
						<Input id={`planka-${unit}`} type="number" min={0} max={index ? 59 : 9999} value={parts[index]} onChange={(event) => setParts(parts.with(index, event.target.value))} required />
					</Field>
				))}
			</div>
		</FormDialog>
	);
}

function StopwatchSection() {
	const t = useStrings();
	const { card, canEdit, update } = useCard();
	const [isEditing, setEditing] = useState(false);
	if (!card.stopwatch && !canEdit) return null;
	const isRunning = !!card.stopwatch?.startedAt;
	return (
		<section>
			<SectionTitle title={t("stopwatch")}>
				{canEdit && <IconButton aria-label={t("changeStopwatch")} className="p-1.5" onClick={() => setEditing(true)}><Pencil className="h-4 w-4" /></IconButton>}
			</SectionTitle>
			<div className="flex items-center gap-2 text-sm text-fg-body">
				{card.stopwatch && <StopwatchTime stopwatch={card.stopwatch} />}
				{canEdit && <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => update({ stopwatch: toggleStopwatch(card.stopwatch) })}>{isRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}{t(isRunning ? "pause" : "start")}</Button>}
			</div>
			{isEditing && <StopwatchDialog onClose={() => setEditing(false)} />}
		</section>
	);
}

/** Who, what kind and by when. */
export function CardDetails({ className }: { className?: string }) {
	const { card } = useCard();
	return (
		<div className={cn("grid grid-cols-2 gap-5 md:grid-cols-1", className)}>
			<Members />
			<Labels />
			{card.type === "project" && <DueDate />}
			{card.type === "project" && <StopwatchSection />}
		</div>
	);
}
