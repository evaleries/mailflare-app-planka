import { cn } from "@mailflare/plugin-sdk/ui";
import { ContactAvatar } from "@mailflare/plugin-sdk/host/components/contacts/contact-avatar";
import type { Member } from "../types";

/** The first letter of a name in that person's colour. Pictures stay in Planka, which shows them only to its own login. */
export function MemberAvatar({ member, className }: { member: Pick<Member, "id" | "name">; className?: string }) {
	return (
		<span title={member.name} className="inline-flex shrink-0">
			<ContactAvatar mailboxId={null} address={member.id} name={member.name} className={cn("h-6 w-6 text-2xs", className)} />
			<span className="sr-only">{member.name}</span>
		</span>
	);
}
