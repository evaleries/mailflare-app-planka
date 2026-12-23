import { z } from "zod";
import { plankaId, readBody } from "./answers";
import { readStoredCards } from "./boards";
import { changeCard, readCard, readComments, readHistory } from "./cards";
import { asPerson } from "./connect";
import { readFile, uploadFile } from "./files";
import { personRoute } from "./person-route";
import { isPlankaId, plankaRequest, Problem } from "./planka";
import type { Access } from "./types";

type Ids = Record<string, string>;

/** The ids in an address are Planka's, and become part of a request to it. */
export function plankaIds(params: Ids): Ids {
	if (!Object.values(params).every(isPlankaId)) throw new Problem("Not found", 404);
	return params;
}

/** Something to look at. */
const look = (read: (access: Access, ids: Ids, query: URLSearchParams) => Promise<unknown>) => personRoute(({ env, user, request, params }) => {
	const ids = plankaIds(params);
	return asPerson(env, user, (access) => read(access, ids, new URL(request.url).searchParams));
});

type Call = [method: "POST" | "PATCH" | "DELETE", path: string, body?: object];

/** A change that is one request to Planka with this person's key, so Planka decides whether they may. */
const change = <T>(schema: z.ZodType<T>, call: (ids: Ids, input: T) => Call) => personRoute(async ({ env, user, request, params }) => {
	const [method, path, body] = call(plankaIds(params), await readBody(request, schema));
	const { item } = await asPerson(env, user, (access) => plankaRequest<{ item: { id: string } }>(access, method, path, body && inPlankaWords(body)));
	return { id: item.id };
});
/** The same for a change that needs no more than its address. */
const act = (call: (ids: Ids) => Call) => change(z.unknown(), call);

/** What Planka calls the fields that have a shorter name here (../types.d.ts). */
const PLANKA_WORDS: Record<string, string> = {
	isDueDone: "isDueCompleted", coverId: "coverAttachmentId", done: "isCompleted", assigneeId: "assigneeUserId",
	onFront: "showOnFrontOfCard", hideDone: "hideCompletedTasks", sharedId: "baseCustomFieldGroupId",
};
const inPlankaWords = (body: object) => Object.fromEntries(Object.entries(body).map(([key, value]) => [PLANKA_WORDS[key] ?? key, value]));

// The limits are Planka's own.
const text = (max: number) => z.string().trim().min(1).max(max);
const longText = z.string().trim().max(1_048_576);
const position = z.number().min(0);
const label = z.object({ name: text(128).nullable(), color: z.string().regex(/^[a-z-]{1,40}$/) });
const cardFields = z.object({
	boardId: plankaId,
	listId: plankaId,
	/** Null in the archive and the trash. */
	position: position.nullable(),
	name: text(1024),
	description: longText.transform((value) => value || null),
	dueDate: z.iso.datetime().nullable(),
	isDueDone: z.boolean(),
	stopwatch: z.object({ startedAt: z.iso.datetime().nullable(), total: z.number().int().min(0) }).nullable(),
	type: z.enum(["project", "story"]),
	coverId: plankaId.nullable(),
	isSubscribed: z.boolean(),
}).partial();

/** The older part of a list, by what the part above gave as `next`. */
function before(query: URLSearchParams, pattern: RegExp): string | null {
	const value = query.get("before");
	if (value && !pattern.test(value)) throw new Problem("Not found", 404);
	return value;
}
const ENTRY = /^\d{1,19}$/;
const STORED_CARD = /^[\d-]{10}T[\d:.]{1,15}Z_\d{1,19}$/;

/** Everything the card window does. */
export const cardRoutes = {
	"planka/cards/[id]": {
		GET: look((access, { id }) => readCard(access, id)),
		PATCH: personRoute(async ({ env, user, request, params }) => {
			const { id } = plankaIds(params);
			const fields = await readBody(request, cardFields);
			await asPerson(env, user, (access) => changeCard(access, id, inPlankaWords(fields)));
			return { id };
		}),
		DELETE: act(({ id }) => ["DELETE", `/cards/${id}`]),
	},
	/** Clears what Planka's bell shows for this card. */
	"planka/cards/[id]/read": { POST: act(({ id }) => ["POST", `/cards/${id}/read-notifications`]) },
	"planka/cards/[id]/copy": { POST: change(z.object({ name: text(1024), position }), ({ id }, copy) => ["POST", `/cards/${id}/duplicate`, copy]) },
	"planka/cards/[id]/members/[member]": {
		PUT: act(({ id, member }) => ["POST", `/cards/${id}/card-memberships`, { userId: member }]),
		DELETE: act(({ id, member }) => ["DELETE", `/cards/${id}/card-memberships/userId:${member}`]),
	},
	"planka/cards/[id]/labels/[label]": {
		PUT: act(({ id, label: labelId }) => ["POST", `/cards/${id}/card-labels`, { labelId }]),
		DELETE: act(({ id, label: labelId }) => ["DELETE", `/cards/${id}/card-labels/labelId:${labelId}`]),
	},
	"planka/boards/[id]/labels": { POST: change(label.extend({ position }), ({ id }, fields) => ["POST", `/boards/${id}/labels`, fields]) },
	"planka/labels/[id]": { PATCH: change(label, ({ id }, fields) => ["PATCH", `/labels/${id}`, fields]), DELETE: act(({ id }) => ["DELETE", `/labels/${id}`]) },

	"planka/cards/[id]/task-lists": { POST: change(z.object({ name: text(128), position }), ({ id }, list) => ["POST", `/cards/${id}/task-lists`, { ...list, onFront: true }]) },
	"planka/task-lists/[id]": {
		PATCH: change(z.object({ name: text(128), position, onFront: z.boolean(), hideDone: z.boolean() }).partial(), ({ id }, fields) => ["PATCH", `/task-lists/${id}`, fields]),
		DELETE: act(({ id }) => ["DELETE", `/task-lists/${id}`]),
	},
	/** A task has a name of its own, or stands for another card. */
	"planka/task-lists/[id]/tasks": { POST: change(z.object({ position }).and(z.union([z.object({ name: text(1024) }), z.object({ linkedCardId: plankaId })])), ({ id }, task) => ["POST", `/task-lists/${id}/tasks`, task]) },
	"planka/tasks/[id]": {
		PATCH: change(z.object({ name: text(1024), position, taskListId: plankaId, done: z.boolean(), assigneeId: plankaId.nullable() }).partial(), ({ id }, fields) => ["PATCH", `/tasks/${id}`, fields]),
		DELETE: act(({ id }) => ["DELETE", `/tasks/${id}`]),
	},

	"planka/cards/[id]/links": { POST: change(z.object({ name: text(128), url: z.url({ protocol: /^https?$/ }).max(2048) }), ({ id }, link) => ["POST", `/cards/${id}/attachments`, { type: "link", ...link }]) },
	"planka/cards/[id]/files": { POST: personRoute(({ env, user, request, params }) => asPerson(env, user, (access) => uploadFile(access, plankaIds(params).id, request))) },
	"planka/files/[id]": {
		GET: look((access, { id }, query) => readFile(access, id, { thumbnail: query.get("thumbnail"), download: query.has("download") })),
		PATCH: change(z.object({ name: text(128) }), ({ id }, fields) => ["PATCH", `/attachments/${id}`, fields]),
		DELETE: act(({ id }) => ["DELETE", `/attachments/${id}`]),
	},

	"planka/cards/[id]/fields/[group]/[field]": {
		PUT: change(z.object({ content: z.string().trim().max(512) }), ({ id, group, field }, { content }) => {
			const path = `/cards/${id}/custom-field-values/customFieldGroupId:${group}:customFieldId:${field}`;
			return content ? ["PATCH", path, { content }] : ["DELETE", path];
		}),
	},
	"planka/cards/[id]/field-groups": {
		POST: change(z.object({ position }).and(z.union([z.object({ name: text(128) }), z.object({ sharedId: plankaId })])), ({ id }, group) => ["POST", `/cards/${id}/custom-field-groups`, group]),
	},
	"planka/field-groups/[id]": {
		PATCH: change(z.object({ name: text(128) }), ({ id }, fields) => ["PATCH", `/custom-field-groups/${id}`, fields]),
		DELETE: act(({ id }) => ["DELETE", `/custom-field-groups/${id}`]),
	},
	"planka/field-groups/[id]/fields": { POST: change(z.object({ name: text(128), position }), ({ id }, field) => ["POST", `/custom-field-groups/${id}/custom-fields`, field]) },
	"planka/fields/[id]": {
		PATCH: change(z.object({ name: text(128), onFront: z.boolean() }).partial(), ({ id }, fields) => ["PATCH", `/custom-fields/${id}`, fields]),
		DELETE: act(({ id }) => ["DELETE", `/custom-fields/${id}`]),
	},

	"planka/cards/[id]/comments": {
		GET: look((access, { id }, query) => readComments(access, id, before(query, ENTRY))),
		POST: change(z.object({ text: longText.min(1) }), ({ id }, comment) => ["POST", `/cards/${id}/comments`, comment]),
	},
	"planka/comments/[id]": {
		PATCH: change(z.object({ text: longText.min(1) }), ({ id }, comment) => ["PATCH", `/comments/${id}`, comment]),
		DELETE: act(({ id }) => ["DELETE", `/comments/${id}`]),
	},
	"planka/cards/[id]/history": { GET: look((access, { id }, query) => readHistory(access, id, before(query, ENTRY))) },

	/** Cards of the archive or the trash. */
	"planka/lists/[id]/cards": { GET: look((access, { id }, query) => readStoredCards(access, id, { before: before(query, STORED_CARD), search: (query.get("search") ?? "").trim().slice(0, 128) })) },
};
