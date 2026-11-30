import type { EditorTool } from "./ui";
import type { Handle, SnapSet } from "../lib/transform";
import type { MetricSpec } from "../constants/defaults";

export type Vec = [number, number];

export interface NodeRef {
  p: number;
  n: number;
}

export interface PathNode {
  x: number;
  y: number;
  /** incoming handle, relative to the node */
  hi?: Vec;
  /** outgoing handle, relative to the node */
  ho?: Vec;
  /** manual width multiplier, 1 by default */
  w?: number;
  /** pen pressure captured while writing, 0..1 */
  p?: number;
  /** true forces a corner, false forces smooth, undefined detects it */
  corner?: boolean;
}

export type PathKind = "stroke" | "fill";

export interface GlyphPath {
  id: string;
  kind: PathKind;
  closed: boolean;
  nodes: PathNode[];
}

export type GlyphMode = "template" | "custom";
export type GlyphSource = "template" | "hand" | "edit" | "outline";

export interface Glyph {
  mode: GlyphMode;
  source: GlyphSource;
  paths: GlyphPath[];
  /** sidebearing adjustments on top of the global spacing */
  lsb: number;
  rsb: number;
}

export interface Metrics {
  upm: number;
  ascender: number;
  capHeight: number;
  xHeight: number;
  descender: number;
}

export type Cap = "round" | "flat" | "square";
export type Join = "round" | "miter" | "bevel";

export interface Params {
  weight: number;
  contrast: number;
  penAngle: number;
  pressure: number;
  width: number;
  slant: number;
  roundness: number;
  wobble: number;
  overshoot: number;
  spacing: number;
  wordSpace: number;
  cap: Cap;
  join: Join;
}

export interface FontDoc {
  v: 1;
  name: string;
  metrics: Metrics;
  params: Params;
  glyphs: Record<string, Glyph>;
  sample: string;
}

export interface FontMetadata {
  preview: string | null;
  glyphCount: number;
}

export interface FontSummary extends FontMetadata {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

export interface VersionSummary {
  id: string;
  label: string;
  createdAt: number;
  auto: boolean;
  preview: string | null;
}

export interface FontRecord extends FontSummary {
  doc: FontDoc;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface CompiledGlyph {
  char: string;
  /** final outline in glyph space (before spacing offset) */
  contours: Vec[][];
  bounds: Bounds | null;
  /** skeleton after width, wobble and slant, for display */
  skeleton: GlyphPath[];
  advance: number;
  /** x offset that applies spacing to the outline */
  dx: number;
}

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

export interface InkPoint {
  x: number;
  y: number;
  p?: number;
}
