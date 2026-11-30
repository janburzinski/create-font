import type { FontDoc } from "./font";
import type { SavePayload } from "../lib/api";

export interface FontBuildRequest {
  doc: FontDoc;
  family: string;
}

export interface PreparedFont {
  metadata: Pick<SavePayload, "preview" | "glyphCount">;
  buffer: ArrayBuffer;
}

export type FontBuildResponse = PreparedFont | { error: string };
