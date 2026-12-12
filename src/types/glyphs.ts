import type { Metrics, Params, CompiledGlyph, Vec, FontDoc } from "./font";

/**
 * Skeleton templates. Every glyph is drawn as centre lines that the stroker
 * expands with the pen. Coordinates are font units, y up, and use:
 * w glyph width, x x-height, c cap height, a ascender, d descender,
 * o overshoot, h half the pen weight, t the inset a terminal needs.
 *
 * Commands: M x y, L x y, C x1 y1 x2 y2 x y, Z,
 * A cx cy rx ry fromDeg toDeg (elliptical arc, joins the current point),
 * E cx cy rx ry (closed ellipse), D cx cy r (filled dot).
 * Expressions must not contain spaces.
 */
export interface GlyphSpec {
  w: number;
  v?: Record<string, string>;
  p: string[];
  /** composite: base glyph plus marks */
  ref?: string;
  marks?: Mark[];
  /** composite of i or j without the dot (ı), for accents to sit on */
  dotless?: boolean;
  /** small glyphs (superscripts, fractions, ™): drawn with a lighter pen in heavy weights */
  small?: boolean;
}

export interface TemplateEnv {
  metrics: Metrics;
  params: Params;
}

export interface Sample {
  x: number;
  y: number;
  /** unit tangent */
  tx: number;
  ty: number;
  /** width multiplier */
  m: number;
}

export type Handle = "move" | "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export interface Cand {
  at: number;
  label?: string;
  /** only the middle of the box may snap to it */
  middleOnly?: boolean;
}

/** A metric or alignment line a point or box snapped to. */
export interface LineGuide {
  axis: "x" | "y";
  at: number;
  label?: string;
}

/** A spot a point landed on exactly: another point, or anywhere along a stroke's centre line (`path` is its index). */
export interface PointGuide {
  axis: "point";
  x: number;
  y: number;
  on: "node" | "path";
  path: number;
}

/** The direction Shift locked a drag to, through where it started. */
export interface RayGuide {
  axis: "ray";
  x: number;
  y: number;
  dx: number;
  dy: number;
}

export type Guide = LineGuide | PointGuide | RayGuide;

export interface SnapSet {
  xs: Cand[];
  ys: Cand[];
  /** distance in font units that still snaps */
  threshold: number;
  /** thin parts (a bar, a dot) may also put their middle on a line */
  middleToLines?: boolean;
  /** other points a point can land on exactly */
  points?: { at: Vec; path: number }[];
  /** centre lines a point can land anywhere along, flattened */
  lines?: { points: Vec[]; path: number }[];
  /** how near (in the same units) a point or line has to be; defaults to threshold */
  pointThreshold?: number;
}

export interface LaidGlyph {
  char: string;
  x: number;
  glyph: CompiledGlyph | null;
  advance: number;
}

/** Accents and the other small marks that composite letters add to their base letter. */
export type Mark =
  | "dieresis" | "acute" | "grave" | "circumflex" | "caron" | "tilde" | "ring" | "macron" | "breve"
  | "dot" | "doubleacute" | "cedilla" | "commabelow" | "commaabove" | "ogonek" | "caronright" | "slash" | "stroke" | "bar";

export interface SharpCorner {
  path: number;
  node: number;
  at: Vec;
  /** unit vector into the corner's opening, halfway between both edges */
  bisector: Vec;
  /** the corner's opening angle, in radians (π is a straight line) */
  angle: number;
  /** the largest radius that still fits between this corner and its neighbours */
  maxRadius: number;
}

export interface BowlCurve {
  path: number;
  /** the curve runs from this node to the next one */
  node: number;
  a: Vec;
  b: Vec;
  /** where the two end tangents meet: the corner a square version would have */
  corner: Vec;
  dirA: Vec;
  dirB: Vec;
  reachA: number;
  reachB: number;
  /** how far the handles reach toward the corner: about 0.55 for a circle, 1 for a square corner */
  shape: number;
}

/** One piece of an exported contour, in whole font units. */
export type OutlineSegment =
  | { kind: "line"; to: Vec }
  | { kind: "curve"; c1: Vec; c2: Vec; to: Vec };

export interface FittedContour {
  start: Vec;
  segments: OutlineSegment[];
}

export interface FitResult {
  doc: FontDoc;
  fitted: string[];
}
