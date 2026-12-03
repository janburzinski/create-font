import type { EditorTool } from "./ui";
import type { Bounds, FontDoc, Glyph, GlyphPath, InkPoint, NodeRef, Vec } from "./font";
import type { Handle, SnapSet } from "../lib/transform";
import type { MetricSpec } from "../constants/defaults";

/** Canvas interaction state for the Design stage and the glyph editor (browser-only, unlike ./font). */
export type StageEdit =
  | { kind: "move"; char: string; idx: number; box: Bounds; glyph: Glyph; base: GlyphPath[]; moved: boolean }
  | { kind: "box"; char: string; idx: number; handle: Handle; box: Bounds; base: GlyphPath[]; inset: number; snap: SnapSet }
  | { kind: "point"; char: string; ref: NodeRef; part: "node" | "hi" | "ho"; base: GlyphPath[] }
  | { kind: "metric"; spec: MetricSpec; value: number };

export type GlyphEditorProps = {
  doc: FontDoc;
  char: string;
  transformAll?: boolean;
} & (
  | { mode: "edit"; tool: EditorTool; selection: () => NodeRef[]; setSelection: (next: NodeRef[]) => void }
  | { mode: "write"; tool: "draw"; showGhost: boolean }
);

export interface CanvasView {
  s: number;
  ox: number;
  oy: number;
}

export type GlyphAction =
  | { kind: "draw"; samples: (InkPoint & { screen: Vec })[] }
  | { kind: "edit"; framed: boolean; apply: (e: PointerEvent, pt: Vec) => void }
  | { kind: "box"; start: Vec; base: GlyphPath[]; handle: Handle; box: Bounds; inset: number; scope: ReadonlySet<string> | null; snap: SnapSet }
  | { kind: "marquee"; start: Vec; end: Vec; add: boolean }
  | { kind: "pan"; start: Vec; origin: Vec };

export type GlyphGesture =
  | (GlyphAction & { id: number; finger: boolean })
  | { kind: "pinch"; distance: number; center: Vec; view: CanvasView };
