import type { FontDoc } from "../../types/font";
import { track } from "../app/analytics";
import { buildFont, fileName } from "./otf";

/** Builds the .otf and saves it through the browser. */
export function downloadFont(doc: FontDoc) {
  const buffer = buildFont(doc);
  track("font_exported", { glyphs: Object.keys(doc.glyphs).length, kb: Math.round(buffer.byteLength / 1024) });
  const blob = new Blob([buffer], { type: "font/otf" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = fileName(doc);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
