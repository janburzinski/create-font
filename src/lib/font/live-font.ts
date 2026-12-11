import type { FontDoc } from "../../types/font";
import type { FontBuildRequest, FontBuildResponse, PreparedFont } from "../../types/font-worker";
import { payloadOf, rememberFontMetadata } from "./doc";
import type { SavePayload } from "../../types/api";

// Undefined before the first request; null after a transport failure.
let worker: Worker | null | undefined;
let ready = Promise.resolve();

async function build(request: FontBuildRequest): Promise<PreparedFont> {
  let response: FontBuildResponse | undefined;
  if (worker !== null) {
    try {
      const active = worker ??= new Worker(new URL("../export/font.worker.ts", import.meta.url), { type: "module" });
      response = await new Promise<FontBuildResponse>((resolve, reject) => {
        active.onmessage = ({ data }: MessageEvent<FontBuildResponse>) => resolve(data);
        active.onerror = (event) => reject(new Error(event.message));
        active.onmessageerror = () => reject(new Error("Could not read the font worker response"));
        active.postMessage(request);
      });
      active.onmessage = null;
      active.onerror = null;
      active.onmessageerror = null;
    } catch {
      worker?.terminate();
      worker = null;
    }
  }
  if (!response) return (await import("../export/prepare-font")).prepareFont(request);
  if ("error" in response) throw new Error(response.error);
  return response;
}

/** What a new font is saved with; its preview is drawn by the font worker, off the UI thread. */
export async function payloadInBackground(doc: FontDoc): Promise<SavePayload> {
  // the family name only labels the throwaway font file; the preview doesn't depend on it
  const { metadata } = await prepareLiveFont({ doc, family: "create-new" });
  rememberFontMetadata(doc, metadata);
  return payloadOf(doc);
}

/** One request owns the worker's handlers until its response or fallback settles. */
export function prepareLiveFont(request: FontBuildRequest): Promise<PreparedFont> {
  const result = ready.then(() => build(request));
  ready = result.then(() => {}, () => {});
  return result;
}
