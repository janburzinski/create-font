import type { FontSummary } from "../../src/types/font";
import { json } from "./http";

const encoder = new TextEncoder();

export async function fontListTag(owner: string, fonts: FontSummary[]) {
  const revisions = fonts.map(({ id, createdAt, updatedAt }) => [id, createdAt, updatedAt]);
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(JSON.stringify([owner, revisions])));
  return `"fonts-v1-${new Uint8Array(digest).toHex()}"`;
}

export function fontTag({ id, createdAt, updatedAt }: FontSummary) {
  return `"font-v1-${id}-${createdAt}-${updatedAt}"`;
}

export function revalidateFontJson(req: Request, tag: string, body: () => unknown) {
  const headers = { "cache-control": "private, no-cache", vary: "Cookie", etag: `W/${tag}` };
  const match = req.headers.get("if-none-match");
  if (match === "*" || match?.split(",").some((candidate) => candidate.trim().replace(/^W\//, "") === tag)) {
    return new Response(null, { status: 304, headers });
  }
  return json(body(), 200, headers);
}
