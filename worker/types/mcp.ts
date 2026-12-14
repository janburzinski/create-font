
export interface McpProps {
  userId: string;
  email: string;
  /** the app's registered name, for analytics (grants from before it was kept lack it) */
  client?: string;
}

export type Track = (event: string, properties: Record<string, unknown>) => void;

/** Who an agent call is for, passed from the MCP request to the account's LiveLink. */
export interface AgentMeta {
  userId: string;
  email: string;
  origin: string;
  /** the app's name, e.g. "Claude"; shown in History ("Before Claude's changes") */
  client?: string;
}

/** What the server keeps between an agent's calls when no tab is open (LiveLink storage). */
export interface AgentState {
  current(): string | null;
  setCurrent(id: string): void;
  checkpointDue(fontId: string): boolean;
  checkpointed(fontId: string): void;
  /** revBefore: the revision the change was made on; revAfter: the one it saved as */
  pushStep(fontId: string, before: string, after: string, revBefore: number, revAfter: number, keep: number): void;
  /** the step undo (or redo) would apply: the document to write and the revision the font must be at */
  nextStep(fontId: string, direction: "undo" | "redo"): { seq: number; doc: string; rev: number } | null;
  moveStep(fontId: string, seq: number, direction: "undo" | "redo", rev: number): void;
  /** an agent changed a font while no tab was open: remembered and told to tabs */
  changed(fontId: string, name: string, by: string): void;
}

/** A font an agent changed without the editor, for the tab to mention. */
export type AgentChange = { font: string; name: string; by: string; at: number; count: number };
