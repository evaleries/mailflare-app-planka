/** The one connection to a Planka server, made by the primary administrator. */
export type Connection = {
	/** Address without a slash at the end. */
	url: string;
	/** The Planka administrator the key belongs to. */
	userId: string;
	name: string;
	/** Encrypted. */
	key: string;
};

/** What is known about one Mailflare account. No record: Planka was never opened. */
export type Person =
	/** A request is connecting this person right now. */
	| { state: "connecting"; at: number }
	/** No Planka account uses this person's address. */
	| { state: "none" }
	/** An administrator picked this account. Its key is made when the person first uses it. */
	| { state: "assigned"; plankaUserId: string }
	/** Their Planka account has a key that was not made here, or the one made here stopped working. The account is kept, as an administrator may have picked it. */
	| { state: "key_exists"; plankaUserId: string; prefix: string | null }
	/** `key` is encrypted; null for the administrator whose key is the connection's own. `prefix` is the part Planka shows, to recognise the key there. */
	| { state: "connected"; plankaUserId: string; name: string; key: string | null; prefix: string | null };

/** `off`: no connection yet. `available`: not tried for this person. */
export type PersonState = Exclude<Person["state"], "assigned"> | "off" | "available";

/** What a request to Planka needs: acts as one person, with that person's rights. */
export type Access = { url: string; key: string; plankaUserId: string };

export type Account = { id: string; name: string; email: string; username: string | null; isAdmin: boolean; keyPrefix: string | null };

export type CardLink = { cardId: string; url: string };

/** A card the assistant proposed; nothing exists in Planka until the person creates it. */
export type CardDraft = { name: string; description: string; boardId: string | null; dueDate: string | null; messageId: string | null };
