import type { FontBuildRequest, PreparedFont } from "../types/font-worker";
import { payloadOf } from "./doc";
import { buildFont } from "./otf";

export function prepareFont({ doc, family }: FontBuildRequest): PreparedFont {
  const { preview, glyphCount } = payloadOf(doc);
  return { metadata: { preview, glyphCount }, buffer: buildFont(doc, family) };
}
