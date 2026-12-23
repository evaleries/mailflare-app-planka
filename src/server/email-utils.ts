export type CardEmail = { subject: string; from: string; sentAt: Date; text: string };

const MAX_TEXT = 10_000;

/**
 * Email text is written by strangers and Planka reads descriptions as Markdown: without this a mail could put a remote
 * picture (which tells the sender who looks at the card) or a link under a false name on the board.
 */
export function asPlainMarkdown(text: string): string {
	return text.replace(/[\\`[\]<>]/g, "\\$&");
}

/** A card is about the matter, so its title does without the "Re:" and "Fwd:" in front of the subject. */
export const cardTitle = (subject: string) => subject.replace(/^(\s*(re|fwd?)\s*:)+/i, "").trim();

/** The card's description: what the person wrote, where the email came from, and its text when they asked for it. */
export function cardDescription({ note, email, link, includeText }: { note: string; email: CardEmail; link: string; includeText: boolean }): string {
	const about = [
		`**From:** ${asPlainMarkdown(email.from)}`,
		`**Sent:** ${email.sentAt.toISOString().slice(0, 16).replace("T", " ")} UTC`,
		`[Open the email](${link})`,
	].join("  \n");
	const text = email.text.length > MAX_TEXT ? `${email.text.slice(0, MAX_TEXT)}…` : email.text;
	// Two spaces keep the line breaks of the mail.
	const quote = includeText && text ? asPlainMarkdown(text).split(/\r?\n/).map((line) => `> ${line}  `).join("\n") : "";
	return [note.trim(), about, quote].filter(Boolean).join("\n\n");
}
