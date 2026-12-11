import { MAX_BODY } from "../constants/fonts";
import { HttpError } from "./http";

function checkSize(length: number) {
  if (length > MAX_BODY) throw new HttpError(413, "Font is too large to save");
}

export async function readBody(request: Request): Promise<Record<string, unknown>> {
  checkSize(Number(request.headers.get("content-length") ?? 0));
  let text = "";
  if (request.body) {
    // count bytes as they arrive, for requests without (or with a wrong) declared length
    let bytes = 0;
    const decoder = new TextDecoder();
    for await (const chunk of request.body) {
      checkSize((bytes += chunk.byteLength));
      text += decoder.decode(chunk, { stream: true });
    }
    text += decoder.decode();
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new HttpError(400, "Invalid JSON");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new HttpError(400, "Expected a JSON object");
  }
  return data as Record<string, unknown>;
}

export async function readDocument(request: Request) {
  const body = await readBody(request);
  if (!body.doc || typeof body.doc !== "object" || Array.isArray(body.doc)) throw new HttpError(400, "doc is required");
  if (!plain(body.doc, 0)) throw new HttpError(400, "Invalid font document");
  if (body.glyphCount !== undefined && !(Number.isSafeInteger(body.glyphCount) && (body.glyphCount as number) >= 0 && (body.glyphCount as number) <= 65_535)) {
    throw new HttpError(400, "Invalid glyph count");
  }
  return {
    body,
    doc: JSON.stringify(body.doc),
    preview: typeof body.preview === "string" ? body.preview.slice(0, 200_000) : null,
  };
}

/** Nested no deeper than a font ever is, and only finite numbers (1e999 parses as Infinity and saves as null). */
function plain(value: unknown, depth: number): boolean {
  if (typeof value === "number") return Number.isFinite(value);
  if (!value || typeof value !== "object") return true;
  if (depth > 24) return false;
  for (const child of Array.isArray(value) ? value : Object.values(value)) if (!plain(child, depth + 1)) return false;
  return true;
}

export function cleanName(value: unknown, fallback = "Untitled") {
  const name = typeof value === "string" ? value.trim() : "";
  return name.slice(0, 80) || fallback;
}
