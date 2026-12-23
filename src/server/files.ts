import { getInlineContentType } from "@mailflare/plugin-sdk/host/lib/http/content-type";
import type { CardFile } from "../types";
import { plankaDownload, plankaRequest, plankaUpload, Problem } from "./planka";
import type { RawFile } from "./planka-types";
import type { Access } from "./types";

/** Planka recognises a file by its content, which plain text does not have. */
const TEXT_TYPES: Record<string, string> = { txt: "text/plain", log: "text/plain", csv: "text/csv", json: "application/json" };

function shows(type: string | null): Extract<CardFile, { type: "file" }>["shows"] {
	const inline = getInlineContentType(type);
	if (!inline) return null;
	const [kind] = inline.split("/");
	return kind === "image" || kind === "audio" || kind === "video" ? kind : "page";
}

export function presentFile({ id, type, name, createdAt, data }: RawFile): CardFile {
	if (type === "link") return { id, type, name, createdAt, url: data.url };
	const fileName = data.url.slice(data.url.lastIndexOf("/") + 1);
	const extension = fileName.slice(fileName.lastIndexOf(".") + 1).toLowerCase();
	const address = `/api/planka/files/${id}`;
	const thumbnail = data.thumbnailUrls?.outside360;
	return {
		id, type, name, createdAt, address, fileName,
		size: data.size ?? 0,
		shows: shows(data.mimeType ?? TEXT_TYPES[extension] ?? null),
		thumbnail: thumbnail ? `${address}?thumbnail=${thumbnail.slice(thumbnail.lastIndexOf("/") + 1)}` : null,
	};
}

/**
 * Hands a file out from this address. Somebody uploaded it, so only what cannot run script is shown; HTML, SVG and
 * everything unknown is downloaded.
 */
export async function readFile(access: Access, id: string, { thumbnail, download }: { thumbnail: string | null; download: boolean }): Promise<Response> {
	if (thumbnail && !/^outside-(360|720)\.[a-z0-9]{1,8}$/.test(thumbnail)) throw new Problem("Not found", 404);
	const file = await plankaDownload(access, `/attachments/${id}/download/${thumbnail ? `thumbnails/${thumbnail}` : "file"}`);
	const type = download ? null : getInlineContentType(file.headers.get("Content-Type"));
	return new Response(file.body, {
		headers: {
			"Content-Type": type ?? "application/octet-stream",
			"Content-Disposition": type ? "inline" : "attachment",
			"X-Content-Type-Options": "nosniff",
			// As in Drive: a sandbox stops Chrome's PDF viewer, and a PDF cannot run script here.
			"Content-Security-Policy": type === "application/pdf" ? "frame-ancestors 'self'" : "default-src 'none'; style-src 'unsafe-inline'; sandbox",
			"Referrer-Policy": "no-referrer",
			// A file never changes under its id. Someone else who signs in here has another cookie and asks again.
			"Cache-Control": "private, max-age=3600",
			Vary: "Cookie",
		},
	});
}

/** `request` is the form Planka's own upload sends: `type`, `name` and `file`. */
export async function uploadFile(access: Access, cardId: string, request: Request): Promise<{ id: string }> {
	if (!request.headers.get("Content-Type")?.startsWith("multipart/form-data")) throw new Problem("Choose a file", 400);
	// The form can be sent only once, so a key that stopped working has to show before.
	await plankaRequest(access, "GET", `/cards/${cardId}`);
	return { id: (await plankaUpload<{ item: { id: string } }>(access, `/cards/${cardId}/attachments`, request)).item.id };
}
