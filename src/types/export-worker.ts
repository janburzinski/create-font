import type { FontDoc } from "./font";
import type { FontFormat, BuiltFont } from "./export";

export interface ExportRequest {
  id: number;
  doc: FontDoc;
  formats: FontFormat[];
}

export type ExportResponse = { id: number; font: BuiltFont } | { id: number; error: string };