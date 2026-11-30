export type View = "design" | "glyphs" | "write" | "test";

export type Route =
  | { name: "library" }
  | { name: "font"; id: string; view: View };

export type SaveState = "idle" | "dirty" | "saving" | "saved" | "offline" | "error" | "conflict";

export type EditorTool = "select" | "pen" | "draw" | "erase";
