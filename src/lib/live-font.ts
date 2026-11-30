import type { FontBuildRequest, FontBuildResponse, PreparedFont } from "../types/font-worker";

// Undefined before the first request; null after a transport failure.
let worker: Worker | null | undefined;
let ready = Promise.resolve();

async function build(request: FontBuildRequest): Promise<PreparedFont> {
  let response: FontBuildResponse | undefined;
  if (worker !== null) {
    try {
      const active = worker ??= new Worker(new URL("./font.worker.ts", import.meta.url), { type: "module" });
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
  if (!response) return (await import("./prepare-font")).prepareFont(request);
  if ("error" in response) throw new Error(response.error);
  return response;
}

/** One request owns the worker's handlers until its response or fallback settles. */
export function prepareLiveFont(request: FontBuildRequest): Promise<PreparedFont> {
  const result = ready.then(() => build(request));
  ready = result.then(() => {}, () => {});
  return result;
}
