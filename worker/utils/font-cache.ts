const encoder = new TextEncoder();

export async function fontListTag(owner: string, fonts: { id: string; created_at: number; updated_at: number }[]) {
  const revisions = fonts.map((font) => [font.id, font.created_at, font.updated_at]);
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(JSON.stringify([owner, revisions])));
  return `"fonts-v1-${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")}"`;
}

export function revalidateFontJson(req: Request, tag: string, body: () => unknown) {
  const headers = new Headers({ "cache-control": "private, no-cache", vary: "Cookie", etag: `W/${tag}` });
  const match = req.headers.get("if-none-match");
  if (match === "*" || match?.split(",").some((candidate) => candidate.trim().replace(/^W\//, "") === tag)) {
    return new Response(null, { status: 304, headers });
  }
  headers.set("content-type", "application/json");
  return new Response(JSON.stringify(body()), { headers });
}
