import { eq } from "drizzle-orm";
import type { PluginUser } from "@mailflare/plugin-sdk";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { messages } from "@mailflare/plugin-sdk/host/db/schema";
import type { SessionUser } from "@mailflare/plugin-sdk/host/lib/auth/types";
import { getLatestEmailContent, htmlToReadableText } from "@mailflare/plugin-sdk/host/lib/email/reply-content-utils";
import { conversationForUser } from "@mailflare/plugin-sdk/host/lib/notes/service";
import type { CardEmail } from "./email-utils";

/** Ids of every email in the conversation, or null when this person may not read it (mailbox access and private drafts). */
export async function conversationIds(env: CloudflareEnv, user: Pick<PluginUser, "id" | "role">, messageId: string): Promise<string[] | null> {
	// The check reads the id and the role only.
	return (await conversationForUser(getDb(env), user as SessionUser, messageId))?.threadKeys ?? null;
}

/** What a card takes from an email, or null when this person may not read it. */
export async function readEmail(env: CloudflareEnv, user: Pick<PluginUser, "id" | "role">, messageId: string): Promise<CardEmail | null> {
	if (!(await conversationIds(env, user, messageId))) return null;
	const [row] = await getDb(env).select({ subject: messages.subject, from: messages.fromAddr, sentAt: messages.createdAt, text: messages.textBody, html: messages.htmlBody }).from(messages).where(eq(messages.id, messageId)).limit(1);
	return row ? { subject: row.subject ?? "", from: row.from, sentAt: row.sentAt, text: getLatestEmailContent(row.text?.trim() ? row.text : htmlToReadableText(row.html, true)) } : null;
}
