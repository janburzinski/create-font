import type { FontDoc, FontMetadata } from "./font";

export interface FontBuildRequest {
  doc: FontDoc;
  family: string;
}

export interface PreparedFont {
  metadata: FontMetadata;
  buffer: ArrayBuffer;
}

export type FontBuildResponse = PreparedFont | { error: string };
