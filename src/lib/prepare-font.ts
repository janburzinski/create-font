import type { FontBuildRequest, PreparedFont } from "../types/font-worker";
import { fontMetadata } from "./doc";
import { buildFont } from "./otf";

export function prepareFont({ doc, family }: FontBuildRequest): PreparedFont {
  return { metadata: fontMetadata(doc), buffer: buildFont(doc, family) };
}
