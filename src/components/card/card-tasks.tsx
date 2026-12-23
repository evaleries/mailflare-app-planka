"use client";

import { Fragment, useState } from "react";
import { Button, Checkbox, cn, confirmDestructive, DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger, IconButton, Input, ProgressBar } from "@mailflare/plugin-sdk/ui";
import { ArrowDown, ArrowUp, Link2, ListChecks, MoreHorizontal, Trash2, UserPlus } from "@mailflare/plugin-sdk/host/components/icons";
import type { BoardCard, Card, Task, TaskList } from "../../types";
import { moveBefore, positionAtEnd } from "../card-utils";
import { MemberAvatar } from "../member-avatar";
import { useSorting } from "../use-sorting";
import { useStrings } from "../use-strings";
import { InlineText } from "./inline-text";
import { LinkCardDialog } from "./link-card-dialog";
import { SectionTitle } from "./section-title";
import { useCard } from "./use-card";

/** A row that Planka has not confirmed yet cannot be changed. */
const isSaved = (item: { id: string }) => /^\d+$/.test(item.id);
const editList = (id: string, edit: (list: TaskList) => TaskList) => (card: Card): Card => ({ ...card, taskLists: card.taskLists.map((list) => (list.id === id ? edit(list) : list)) });
const editTask = (id: string, edit: (task: Task) => Task | null) => (card: Card): Card => ({ ...card, taskLists: card.taskLists.map((list) => ({ ...list, tasks: list.tasks.flatMap((task) => (task.id === id ? edit(task) ?? [] : [task])) })) });

function useTaskMove() {
	const { card, change } = useCard();
	return (taskId: string, listId: string, beforeId: string | null) => {
		const task = card.taskLists.flatMap((list) => list.tasks).find((entry) => entry.id === taskId);
		if (!task) return;
		const taskLists = card.taskLists.map((list) => ({ ...list, tasks: list.id === listId ? moveBefore(list.tasks, task, beforeId) : list.tasks.filter((entry) => entry.id !== taskId) }));
		const { position } = taskLists.find((list) => list.id === listId)!.tasks.find((entry) => entry.id === taskId)!;
		change({ path: `tasks/${taskId}`, method: "PATCH", body: { taskListId: listId, position }, preview: (current) => ({ ...current, taskLists }) });
	};
}

function TaskMenu({ task, list }: { task: Task; list: TaskList }) {
	const t = useStrings();
	const { board, change } = useCard();
	const move = useTaskMove();
	const index = list.tasks.findIndex((entry) => entry.id === task.id);
	const assign = (assigneeId: string | null) => change({ path: `tasks/${task.id}`, method: "PATCH", body: { assigneeId }, preview: editTask(task.id, (current) => ({ ...current, assigneeId })) });
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild><IconButton aria-label={t("taskMenu", { name: task.name })} className="p-1"><MoreHorizontal className="h-4 w-4" /></IconButton></DropdownMenuTrigger>
			<DropdownMenuContent variant="raised">
				{!task.linkedCardId && (
					<DropdownMenuSub>
						<DropdownMenuSubTrigger icon={<UserPlus className="h-4 w-4" />}>{t("assign")}</DropdownMenuSubTrigger>
						<DropdownMenuSubContent variant="raised">
							{board.members.map((member) => <DropdownMenuCheckboxItem key={member.id} checked={task.assigneeId === member.id} onCheckedChange={(isOn) => assign(isOn ? member.id : null)}><span className="flex items-center gap-2"><MemberAvatar member={member} />{member.name}</span></DropdownMenuCheckboxItem>)}
						</DropdownMenuSubContent>
					</DropdownMenuSub>
				)}
				<DropdownMenuItem icon={<ArrowUp className="h-4 w-4" />} disabled={index <= 0} onSelect={() => move(task.id, list.id, list.tasks[index - 1].id)}>{t("moveUp")}</DropdownMenuItem>
				<DropdownMenuItem icon={<ArrowDown className="h-4 w-4" />} disabled={index >= list.tasks.length - 1} onSelect={() => move(task.id, list.id, list.tasks[index + 2]?.id ?? null)}>{t("moveDown")}</DropdownMenuItem>
				<DropdownMenuSeparator />
				<DropdownMenuItem destructive icon={<Trash2 className="h-4 w-4" />} onSelect={() => change({ path: `tasks/${task.id}`, method: "DELETE", preview: editTask(task.id, () => null) })}>{t("delete")}</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

function TaskRow({ task, list }: { task: Task; list: TaskList }) {
	const t = useStrings();
	const { board, canEdit, change, openCard } = useCard();
	const canChange = canEdit && isSaved(task);
	const assignee = board.members.find((member) => member.id === task.assigneeId);
	const { linkedCardId } = task;
	const update = (fields: Partial<Task>) => change({ path: `tasks/${task.id}`, method: "PATCH", body: fields, preview: editTask(task.id, (current) => ({ ...current, ...fields })) });
	return (
		<>
			{/* A linked card is done when that card is in a closed list. */}
			<Checkbox className="mt-1" aria-label={t("taskDone", { name: task.name })} checked={task.done} disabled={!canChange || !!linkedCardId} onChange={(event) => update({ done: event.target.checked })} />
			<div className="min-w-0 flex-1">
				{linkedCardId
					? <Button type="button" variant="ghost" className="-mx-1.5 h-auto max-w-full justify-start whitespace-normal rounded-md px-1.5 py-0.5 text-left font-normal text-accent hover:underline" onClick={() => openCard(linkedCardId)}>{task.name}</Button>
					: <InlineText value={task.name} label={t("taskName")} maxLength={1024} canEdit={canChange} onSave={(name) => update({ name })} className={cn("text-sm text-fg-body", task.done && "text-fg-muted line-through")} />}
			</div>
			{assignee && <MemberAvatar member={assignee} />}
			{canChange && <TaskMenu task={task} list={list} />}
		</>
	);
}

/** Adds a task with a name of its own, or one that stands for another card. */
function useNewTask(list: TaskList) {
	const { change } = useCard();
	return (content: { name: string } | { linked: BoardCard }) => {
		const position = positionAtEnd(list.tasks);
		const [shown, body] = "linked" in content
			? [{ name: content.linked.name, done: content.linked.done, linkedCardId: content.linked.id }, { linkedCardId: content.linked.id, position }]
			: [{ name: content.name, done: false, linkedCardId: null }, { name: content.name, position }];
		const task: Task = { id: `new-${position}`, position, assigneeId: null, ...shown };
		change({ path: `task-lists/${list.id}/tasks`, method: "POST", body, preview: editList(list.id, (current) => ({ ...current, tasks: [...current.tasks, task] })) });
	};
}

function NewTask({ list }: { list: TaskList }) {
	const t = useStrings();
	const addTask = useNewTask(list);
	const [name, setName] = useState("");

	function add() {
		addTask({ name: name.trim() });
		setName("");
	}

	return (
		<form className="flex gap-2 pt-1" onSubmit={(event) => { event.preventDefault(); add(); }}>
			<Input aria-label={t("newTask", { list: list.name })} placeholder={t("addTask")} value={name} maxLength={1024} data-unsaved={!!name.trim() || undefined} onChange={(event) => setName(event.target.value)} className="h-9" />
			{name.trim() && <Button type="submit" variant="outline" className="h-9 px-4">{t("add")}</Button>}
		</form>
	);
}

function TaskListSection({ list, sorting }: { list: TaskList; sorting: ReturnType<typeof useSorting> }) {
	const t = useStrings();
	const { card, canEdit, change } = useCard();
	const addTask = useNewTask(list);
	const [showsDone, setShowsDone] = useState(false);
	const [isLinking, setLinking] = useState(false);
	const canChange = canEdit && isSaved(list);
	const done = list.tasks.filter((task) => task.done).length;
	const visible = list.hideDone && !showsDone ? list.tasks.filter((task) => !task.done) : list.tasks;
	const index = card.taskLists.findIndex((entry) => entry.id === list.id);
	const update = (fields: Partial<TaskList>) => change({ path: `task-lists/${list.id}`, method: "PATCH", body: fields, preview: editList(list.id, (current) => ({ ...current, ...fields })) });

	function move(beforeId: string | null) {
		const taskLists = moveBefore(card.taskLists, list, beforeId);
		change({ path: `task-lists/${list.id}`, method: "PATCH", body: { position: taskLists.find((entry) => entry.id === list.id)!.position }, preview: (current) => ({ ...current, taskLists }) });
	}
	async function remove() {
		if (list.tasks.length && !(await confirmDestructive({ title: t("deleteTasksTitle", { name: list.name }), message: t("deleteTasksMessage", { count: list.tasks.length }), confirmLabel: t("delete") }))) return;
		change({ path: `task-lists/${list.id}`, method: "DELETE", preview: (current) => ({ ...current, taskLists: current.taskLists.filter((entry) => entry.id !== list.id) }) });
	}

	const drop = <li aria-hidden="true" className="h-0.5 rounded-full bg-primary" />;
	const target = sorting.target?.listId === list.id ? sorting.target : null;
	return (
		<section {...(canChange ? sorting.list(list.id) : {})}>
			<div className="flex items-center gap-2">
				<h3 className="min-w-0 flex-1 text-sm"><InlineText value={list.name} label={t("taskListName")} maxLength={128} canEdit={canChange} onSave={(name) => update({ name })} className="text-sm font-semibold text-fg" /></h3>
				{list.tasks.length > 0 && <span className="shrink-0 text-xs text-fg-muted">{t("progress", { done, total: list.tasks.length })}</span>}
				{canChange && (
					<DropdownMenu>
						<DropdownMenuTrigger asChild><IconButton aria-label={t("taskListMenu", { name: list.name })} className="p-1"><MoreHorizontal className="h-4 w-4" /></IconButton></DropdownMenuTrigger>
						<DropdownMenuContent variant="raised">
							<DropdownMenuItem icon={<Link2 className="h-4 w-4" />} onSelect={() => setLinking(true)}>{t("linkCard")}</DropdownMenuItem>
							<DropdownMenuSeparator />
							<DropdownMenuCheckboxItem checked={list.onFront} onCheckedChange={(onFront) => update({ onFront })}>{t("showOnBoard")}</DropdownMenuCheckboxItem>
							<DropdownMenuCheckboxItem checked={list.hideDone} onCheckedChange={(hideDone) => update({ hideDone })}>{t("hideDone")}</DropdownMenuCheckboxItem>
							<DropdownMenuSeparator />
							<DropdownMenuItem icon={<ArrowUp className="h-4 w-4" />} disabled={index <= 0} onSelect={() => move(card.taskLists[index - 1].id)}>{t("moveUp")}</DropdownMenuItem>
							<DropdownMenuItem icon={<ArrowDown className="h-4 w-4" />} disabled={index >= card.taskLists.length - 1} onSelect={() => move(card.taskLists[index + 2]?.id ?? null)}>{t("moveDown")}</DropdownMenuItem>
							<DropdownMenuSeparator />
							<DropdownMenuItem destructive icon={<Trash2 className="h-4 w-4" />} onSelect={() => void remove()}>{t("delete")}</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>
				)}
			</div>
			{list.tasks.length > 0 && <ProgressBar value={(done / list.tasks.length) * 100} aria-label={list.name} />}
			<ul className="pt-1">
				{visible.map((task) => (
					<Fragment key={task.id}>
						{target?.beforeId === task.id && drop}
						<li {...(canChange && isSaved(task) ? sorting.item(task.id) : {})} className={cn("flex items-start gap-2 rounded-lg py-0.5", sorting.dragged === task.id && "opacity-50")}><TaskRow task={task} list={list} /></li>
					</Fragment>
				))}
				{target && target.beforeId === null && drop}
			</ul>
			{list.hideDone && done > 0 && <Button type="button" variant="ghost" size="sm" className="text-fg-muted" onClick={() => setShowsDone(!showsDone)}>{t(showsDone ? "hideDoneNow" : "showDone", { count: done })}</Button>}
			{canChange && <NewTask list={list} />}
			{isLinking && <LinkCardDialog onChoose={(linked) => addTask({ linked })} onClose={() => setLinking(false)} />}
		</section>
	);
}

export function CardTasks() {
	const t = useStrings();
	const { card, canEdit, change, askName } = useCard();
	const move = useTaskMove();
	const sorting = useSorting(move);
	const addList = () => askName({ title: t("newTaskList"), label: t("taskListName"), initial: t("tasksTitle"), onSave: (name) => change({ path: `cards/${card.id}/task-lists`, method: "POST", body: { name, position: positionAtEnd(card.taskLists) } }) });
	if (!card.taskLists.length) return canEdit ? <section><SectionTitle title={t("tasksTitle")} /><Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={addList}><ListChecks className="h-4 w-4" />{t("addTaskList")}</Button></section> : null;
	return (
		<>
			{card.taskLists.map((list) => <TaskListSection key={list.id} list={list} sorting={sorting} />)}
			{canEdit && <Button type="button" variant="ghost" size="sm" className="gap-1.5" onClick={addList}><ListChecks className="h-4 w-4" />{t("addTaskList")}</Button>}
		</>
	);
}
