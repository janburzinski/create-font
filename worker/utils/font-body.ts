import { MAX_BODY } from "../constants/fonts";
import { HttpError } from "./http";

function checkSize(length: number) {
  if (length > MAX_BODY) throw new HttpError(413, "Font is too large to save");
}

export async function readBody(request: Request): Promise<Record<string, unknown>> {
  checkSize(Number(request.headers.get("content-length") ?? 0));
  let text = "";
  if (request.body) {
    // Keep the decoded-text limit for requests without a declared byte length.
    for await (const chunk of request.body.pipeThrough(new TextDecoderStream())) {
      text += chunk;
      checkSize(text.length);
    }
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
  if (!body.doc || typeof body.doc !== "object") throw new HttpError(400, "doc is required");
  return {
    body,
    doc: JSON.stringify(body.doc),
    preview: typeof body.preview === "string" ? body.preview.slice(0, 200_000) : null,
  };
}

export function cleanName(value: unknown, fallback = "Untitled") {
  const name = typeof value === "string" ? value.trim() : "";
  return name.slice(0, 80) || fallback;
}
