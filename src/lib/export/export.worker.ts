import type { ExportRequest, ExportResponse } from "../../types/export-worker";
import { buildFiles } from "./webfont";

self.addEventListener("message", (event: MessageEvent<ExportRequest>) => {
  const { id, doc, formats } = event.data;
  let result: ExportResponse;
  const transfer: Transferable[] = [];
  try {
    const font = buildFiles(doc, formats);
    result = { id, font };
    for (const file of [font.otf, font.woff2]) if (file) transfer.push(file.buffer);
  } catch (error) {
    result = { id, error: String(error) };
  }
  self.postMessage(result, { transfer });
});