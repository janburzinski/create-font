import type { FontBuildRequest, FontBuildResponse, PreparedFont } from "../types/font-worker";

let worker: Worker | null = null;
let workerUnavailable = false;

// The store sends one request at a time and keeps only the latest pending one.
export async function prepareLiveFont(request: FontBuildRequest): Promise<PreparedFont> {
  if (workerUnavailable) return (await import("./prepare-font")).prepareFont(request);
  let response: FontBuildResponse;
  try {
    const active = worker ??= new Worker(new URL("./font.worker.ts", import.meta.url), { type: "module" });
    response = await new Promise<FontBuildResponse>((resolve, reject) => {
      active.onmessage = ({ data }: MessageEvent<FontBuildResponse>) => resolve(data);
      active.onerror = (event) => reject(new Error(event.message));
      active.onmessageerror = () => reject(new Error("Could not read the font worker response"));
      active.postMessage(request);
    });
  } catch {
    worker?.terminate();
    worker = null;
    workerUnavailable = true;
    return (await import("./prepare-font")).prepareFont(request);
  }
  if ("error" in response) throw new Error(response.error);
  return response;
}
