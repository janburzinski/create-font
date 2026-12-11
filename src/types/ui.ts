export type View = "design" | "glyphs" | "write" | "test";

export type Route =
  | { name: "library" }
  | { name: "sign-in" }
  | { name: "agents" }
  | { name: "sounds" }
  | { name: "font"; id: string; view: View };

export type SaveState = "idle" | "dirty" | "saving" | "saved" | "offline" | "error" | "conflict" | "deleted";

export type EditorTool = "select" | "pen" | "draw" | "erase";

export interface Toast {
  id: number;
  text: string;
  tone: "info" | "error";
  action?: { label: string; run: () => void };
}

export interface OpenFont {
  id: string;
  accountId: string;
  baseUpdatedAt?: number;
  lastSnapshotAt: number;
  changedSinceSnapshot: boolean;
  versionRevision: number;
  saving?: Promise<boolean>;
  resolving?: Promise<void>;
  saveTimer?: ReturnType<typeof setTimeout>;
  draftTimer?: ReturnType<typeof setTimeout>;
}

export interface Draft {
  /** The server revision the draft was made on top of. */
  base?: number;
  doc: unknown;
}

export interface MutateOpts {
  /** Keep a drag or slider change out of history until commit(). */
  transient?: boolean;
}
