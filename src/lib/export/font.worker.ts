import type { FontBuildRequest, FontBuildResponse } from "../../types/font-worker";
import { prepareFont } from "./prepare-font";

self.addEventListener("message", (event: MessageEvent<FontBuildRequest>) => {
  let result: FontBuildResponse;
  const transfer: Transferable[] = [];
  try {
    result = prepareFont(event.data);
    transfer.push(result.buffer);
  } catch (error) {
    result = { error: String(error) };
  }
  self.postMessage(result, { transfer });
});
