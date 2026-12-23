"use client";

import { Button, cn, DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger, Field, IconButton, Input, confirmDestructive } from "@mailflare/plugin-sdk/ui";
import { MoreHorizontal, Pencil, Plus, Trash2 } from "@mailflare/plugin-sdk/host/components/icons";
import type { FieldGroup } from "../../types";
import { formatMoment, positionAtEnd } from "../card-utils";
import { useStrings } from "../use-strings";
import { SectionTitle } from "./section-title";
import { useCard } from "./use-card";

/** Changes the fields that only this card has. What a group takes from the project or the board is changed there, in Planka. */
function GroupMenu({ group }: { group: FieldGroup }) {
	const t = useStrings();
	const { change, askName } = useCard();
	const preview = (edit: (current: FieldGroup) => FieldGroup | null) => (card: ReturnType<typeof useCard>["card"]) => ({ ...card, fieldGroups: card.fieldGroups.flatMap((entry) => (entry.id === group.id ? edit(entry) ?? [] : [entry])) });

	async function remove() {
		if (await confirmDestructive({ title: t("deleteFieldsTitle", { name: group.name }), message: t("deleteFieldsMessage"), confirmLabel: t("delete") })) change({ path: `field-groups/${group.id}`, method: "DELETE", preview: preview(() => null) });
	}

	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild><IconButton aria-label={t("groupMenu", { name: group.name })} className="p-1.5"><MoreHorizontal className="h-4 w-4" /></IconButton></DropdownMenuTrigger>
			<DropdownMenuContent variant="raised">
				{!group.isShared && (
					<>
						<DropdownMenuItem icon={<Plus className="h-4 w-4" />} onSelect={() => askName({ title: t("newField"), label: t("fieldName"), onSave: (name) => change({ path: `field-groups/${group.id}/fields`, method: "POST", body: { name, position: positionAtEnd(group.fields) } }) })}>{t("addField")}</DropdownMenuItem>
						<DropdownMenuItem icon={<Pencil className="h-4 w-4" />} onSelect={() => askName({ title: t("rename"), label: t("groupName"), initial: group.name, onSave: (name) => change({ path: `field-groups/${group.id}`, method: "PATCH", body: { name }, preview: preview((current) => ({ ...current, name })) }) })}>{t("rename")}</DropdownMenuItem>
						{group.fields.map((field) => (
							<DropdownMenuSub key={field.id}>
								<DropdownMenuSubTrigger>{field.name}</DropdownMenuSubTrigger>
								<DropdownMenuSubContent variant="raised">
									<DropdownMenuCheckboxItem checked={field.onFront} onCheckedChange={(onFront) => change({ path: `fields/${field.id}`, method: "PATCH", body: { onFront }, preview: preview((current) => ({ ...current, fields: current.fields.map((entry) => (entry.id === field.id ? { ...entry, onFront } : entry)) })) })}>{t("showOnBoard")}</DropdownMenuCheckboxItem>
									<DropdownMenuItem icon={<Pencil className="h-4 w-4" />} onSelect={() => askName({ title: t("rename"), label: t("fieldName"), initial: field.name, onSave: (name) => change({ path: `fields/${field.id}`, method: "PATCH", body: { name }, preview: preview((current) => ({ ...current, fields: current.fields.map((entry) => (entry.id === field.id ? { ...entry, name } : entry)) })) }) })}>{t("rename")}</DropdownMenuItem>
									<DropdownMenuItem destructive icon={<Trash2 className="h-4 w-4" />} onSelect={() => change({ path: `fields/${field.id}`, method: "DELETE", preview: preview((current) => ({ ...current, fields: current.fields.filter((entry) => entry.id !== field.id) })) })}>{t("delete")}</DropdownMenuItem>
								</DropdownMenuSubContent>
							</DropdownMenuSub>
						))}
						<DropdownMenuSeparator />
					</>
				)}
				<DropdownMenuItem destructive icon={<Trash2 className="h-4 w-4" />} onSelect={() => void remove()}>{t("deleteFields")}</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

function Group({ group, isOwn }: { group: FieldGroup; isOwn: boolean }) {
	const t = useStrings();
	const { card, canEdit, change } = useCard();
	const filled = canEdit ? group.fields : group.fields.filter((field) => card.fieldValues[`${group.id}:${field.id}`]);
	if (!canEdit && !filled.length) return null;
	return (
		<section>
			<SectionTitle title={group.name}>{canEdit && isOwn && <GroupMenu group={group} />}</SectionTitle>
			<div className="space-y-3">
				{filled.map((field) => {
					const key = `${group.id}:${field.id}`;
					const value = card.fieldValues[key] ?? "";
					if (!canEdit) return <p key={field.id} className="text-sm text-fg-body"><span className="block text-xs text-fg-muted">{field.name}</span>{value}</p>;
					return (
						<Field key={field.id} label={field.name} htmlFor={`planka-field-${key}`} spacing="sm">
							{/* Another value from outside starts the field over. */}
							<Input
								key={value}
								id={`planka-field-${key}`}
								data-escapes
								defaultValue={value}
								maxLength={512}
								className="h-9"
								onKeyDown={(event) => {
									if (event.key === "Escape") event.currentTarget.value = value;
									if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur();
								}}
								onBlur={(event) => {
									const content = event.target.value.trim();
									if (content !== value) change({ path: `cards/${card.id}/fields/${group.id}/${field.id}`, method: "PUT", body: { content }, preview: (current) => ({ ...current, fieldValues: { ...current.fieldValues, [key]: content } }) });
								}}
							/>
						</Field>
					);
				})}
				{!group.fields.length && <p className="text-sm text-fg-muted">{t("noFields")}</p>}
			</div>
		</section>
	);
}

/** The board's own fields and those of this card. */
export function CardFields({ className }: { className?: string }) {
	const t = useStrings();
	const { card, board, summary, canEdit, change, askName } = useCard();
	const add = (body: { name: string } | { sharedId: string }) => change({ path: `cards/${card.id}/field-groups`, method: "POST", body: { ...body, position: positionAtEnd(card.fieldGroups) } });
	const newGroup = () => askName({ title: t("newFields"), label: t("groupName"), onSave: (name) => add({ name }) });
	const shared = summary?.sharedFields ?? [];
	return (
		<div className={cn("space-y-5", className)}>
			{board.fieldGroups.map((group) => <Group key={group.id} group={group} isOwn={false} />)}
			{card.fieldGroups.map((group) => <Group key={group.id} group={group} isOwn />)}
			{canEdit && !shared.length && <Button type="button" variant="ghost" size="sm" className="gap-1.5" onClick={newGroup}><Plus className="h-4 w-4" />{t("addFields")}</Button>}
			{canEdit && shared.length > 0 && (
				<DropdownMenu>
					<DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="sm" className="gap-1.5"><Plus className="h-4 w-4" />{t("addFields")}</Button></DropdownMenuTrigger>
					<DropdownMenuContent variant="raised" align="start">
						{shared.map((group) => <DropdownMenuItem key={group.id} onSelect={() => add({ sharedId: group.id })}>{group.name}</DropdownMenuItem>)}
						<DropdownMenuSeparator />
						<DropdownMenuItem icon={<Plus className="h-4 w-4" />} onSelect={newGroup}>{t("newFields")}</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			)}
			<p className="text-xs text-fg-muted">{t("createdBy", { name: card.creator ?? t("someone"), date: formatMoment(card.createdAt) })}</p>
		</div>
	);
}
