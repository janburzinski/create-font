import type { FontDoc } from "./font";
import type { BuiltFont, FontFormat } from "../lib/webfont";

export interface ExportRequest {
  id: number;
  doc: FontDoc;
  formats: FontFormat[];
}

export type ExportResponse = { id: number; font: BuiltFont } | { id: number; error: string };