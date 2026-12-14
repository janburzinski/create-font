import type { FontDoc, FontSummary, VersionSummary } from "./font";
import type { View } from "./ui";
import type { BuiltFont, FontFormat } from "./export";

/** What a tool sends back: data for the agent, and optionally pictures or files. */
export interface OpResult {
  summary?: string;
  data?: unknown;
  images?: { data: string; mimeType: string }[];
  files?: { name: string; mimeType: string; data: string }[];
}

/** A font a tool works on, and whether it's the one open in the user's editor. */
export interface AgentFont { id: string; doc: FontDoc; open: boolean }

/** Whether a change reached the account. */
export interface AgentSaved { saved: boolean; note?: string }

/** The font tools use when the agent passes no fontId. */
export interface AgentCurrent { id: string; name: string; view?: View; selectedChar?: string | null; saveState?: string }

/**
 * Where agent tools run. "editor": the user's open create tab, live, with its undo history.
 * "server": the saved fonts, when no tab is open; the user sees the result next time.
 */
export interface AgentBackend {
  where: "editor" | "server";
  account: string;
  editorUrl: string;
  current(): Promise<AgentCurrent | null>;
  listFonts(): Promise<FontSummary[]>;
  /** omitted id: the current font */
  read(id: string | undefined): Promise<AgentFont>;
  /** one change, one undo step, saved; the agent's first change in a while saves a version from before */
  edit(id: string | undefined, change: (d: FontDoc) => FontDoc, select?: string): Promise<AgentFont & AgentSaved>;
  create(doc: FontDoc, view: View): Promise<AgentFont>;
  open(id: string, view: View | undefined): Promise<AgentFont & { view?: View }>;
  versions(id: string | undefined): Promise<VersionSummary[]>;
  snapshot(id: string | undefined, label?: string): Promise<VersionSummary>;
  restore(id: string | undefined, versionId: string): Promise<{ label: string } & AgentSaved>;
  step(id: string | undefined, direction: "undo" | "redo", steps: number): Promise<{ steps: number; reason?: string } & AgentSaved>;
  /** moves the editor; returns what happened */
  show(id: string | undefined, view: View | undefined, char: string | undefined): Promise<string>;
  build(doc: FontDoc, formats: FontFormat[]): Promise<BuiltFont>;
  /** several fonts at once (a family), where that's faster than one after another */
  buildMany?(docs: FontDoc[], formats: FontFormat[]): Promise<BuiltFont[]>;
  saveState?(): string;
}

/** A font an agent changed while create wasn't open, as the server tells a tab. */
export interface AgentChangeNote { font: string; name: string; by: string; at: number }
