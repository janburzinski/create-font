import type { VersionSummary } from "../../src/types/font";

export interface FontRouteContext {
  request: Request;
  db: D1Database;
  owner: string;
  id: string;
}

export type FontRoute = (context: FontRouteContext) => Promise<Response>;

export type VersionRow = Omit<VersionSummary, "auto"> & { auto: number };
