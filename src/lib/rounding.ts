import type { Glyph, GlyphPath, PathNode, Vec } from "../types/font";

/**
 * Two kinds of rounding, both edited by dragging dots in the glyph editor:
 * - sharp corners get a circular fillet of a given radius, applied to the skeleton just before it is stroked,
 *   so the editable points stay where they are;
 * - bowl curves (cubic quarter arcs) get squarer or rounder by changing their handle lengths.
 */

const TURN_MIN = (12 * Math.PI) / 180;
const FILLET_SHARE = 0.45;
export const BOWL_MIN = 0.2;
export const BOWL_MAX = 1;

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1]];
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1];
const len = (a: Vec) => Math.hypot(a[0], a[1]);
const unit = (a: Vec): Vec | null => {
  const l = len(a);
  return l > 1e-9 ? [a[0] / l, a[1] / l] : null;
};
const at = (n: PathNode): Vec => [n.x, n.y];
const hasHandle = (h: Vec | undefined): h is Vec => !!h && (h[0] !== 0 || h[1] !== 0);
const editable = (path: GlyphPath) => !path.id.startsWith("mark");

/** Where the outline leaves a node toward its neighbour, following handles when there are any. */
function direction(nodes: PathNode[], i: number, closed: boolean, step: 1 | -1): Vec | null {
  const j = i + step;
  const k = closed ? (j + nodes.length) % nodes.length : j;
  if (k < 0 || k >= nodes.length || k === i) return null;
  const n = nodes[i], m = nodes[k];
  const own = step === 1 ? n.ho : n.hi;
  const theirs = step === 1 ? m.hi : m.ho;
  const target = hasHandle(own) ? add(at(n), own) : hasHandle(theirs) ? add(at(m), theirs) : at(m);
  return unit(sub(target, at(n)));
}

function neighbourDistance(nodes: PathNode[], i: number, closed: boolean, step: 1 | -1) {
  const k = closed ? (i + step + nodes.length) % nodes.length : i + step;
  return len(sub(at(nodes[k]), at(nodes[i])));
}

// ---- sharp corners -----------------------------------------------------------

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

export function sharpCorners(paths: GlyphPath[]): SharpCorner[] {
  const out: SharpCorner[] = [];
  paths.forEach((path, p) => {
    const { nodes } = path;
    if (!editable(path) || nodes.length < 3) return;
    const closed = path.closed;
    nodes.forEach((node, i) => {
      if (node.corner === false) return;
      const toPrev = direction(nodes, i, closed, -1);
      const toNext = direction(nodes, i, closed, 1);
      if (!toPrev || !toNext) return;
      const angle = Math.acos(Math.max(-1, Math.min(1, dot(toPrev, toNext))));
      if (node.corner !== true && Math.PI - angle < TURN_MIN) return;
      const bisector = unit(add(toPrev, toNext));
      if (!bisector || angle < 1e-3) return;
      const reach = FILLET_SHARE * Math.min(neighbourDistance(nodes, i, closed, -1), neighbourDistance(nodes, i, closed, 1));
      out.push({ path: p, node: i, at: at(node), bisector, angle, maxRadius: reach * Math.tan(angle / 2) });
    });
  });
  return out;
}

/** The radius a corner is drawn with: its own, else the letter's. */
export const cornerRadiusOf = (glyph: Pick<Glyph, "cornerRadius"> | undefined, node: PathNode) => node.round ?? glyph?.cornerRadius ?? 0;

/** Where a corner's dot sits for a given radius: a fixed inset at zero, then the fillet's centre. */
export function cornerDot(c: SharpCorner, radius: number, inset: number): Vec {
  const r = Math.min(radius, c.maxRadius);
  return add(c.at, mul(c.bisector, inset + r / Math.sin(c.angle / 2)));
}

/** The radius for a dot dragged to `point` (the inverse of cornerDot), clamped to what fits. */
export function cornerRadiusAt(c: SharpCorner, point: Vec, inset: number): number {
  const along = dot(sub(point, c.at), c.bisector) - inset;
  const r = Math.max(0, along) * Math.sin(c.angle / 2);
  return Math.round(Math.min(r, c.maxRadius));
}

/** Replaces each rounded corner with a circular arc, leaving everything else untouched. */
export function roundCorners(paths: GlyphPath[], letterRadius = 0): GlyphPath[] {
  if (!(letterRadius > 0) && !paths.some((p) => p.nodes.some((n) => (n.round ?? 0) > 0))) return paths;
  const corners = new Map(sharpCorners(paths).map((c) => [c.path + ":" + c.node, c]));
  return paths.map((path, p) => {
    if (!editable(path)) return path;
    const nodes: PathNode[] = [];
    let changed = false;
    path.nodes.forEach((node, i) => {
      const c = corners.get(p + ":" + i);
      const r = c ? Math.min(cornerRadiusOf({ cornerRadius: letterRadius }, node), c.maxRadius) : 0;
      if (!c || r <= 0.5) return void nodes.push(node);
      changed = true;
      const half = c.angle / 2;
      const t = r / Math.tan(half);
      const toPrev = direction(path.nodes, i, path.closed, -1)!;
      const toNext = direction(path.nodes, i, path.closed, 1)!;
      const h = (4 / 3) * Math.tan((Math.PI - c.angle) / 4) * r;
      const shorten = (handle: Vec | undefined, toward: Vec): Vec | undefined =>
        hasHandle(handle) ? mul(toward, Math.max(len(handle) - t, len(handle) * 0.25)) : undefined;
      const a = add(c.at, mul(toPrev, t));
      const b = add(c.at, mul(toNext, t));
      const { round: _round, corner: _corner, hi, ho, ...rest } = node;
      nodes.push({ ...rest, x: a[0], y: a[1], hi: shorten(hi, toPrev), ho: mul(toPrev, -h), corner: false });
      nodes.push({ ...rest, x: b[0], y: b[1], hi: mul(toNext, -h), ho: shorten(ho, toNext), corner: false });
    });
    return changed ? { ...path, nodes } : path;
  });
}

// ---- bowl curves -------------------------------------------------------------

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

export function bowlCurves(paths: GlyphPath[]): BowlCurve[] {
  const out: BowlCurve[] = [];
  paths.forEach((path, p) => {
    if (!editable(path)) return;
    const { nodes } = path;
    const count = path.closed ? nodes.length : nodes.length - 1;
    for (let i = 0; i < count; i++) {
      const A = nodes[i], B = nodes[(i + 1) % nodes.length];
      if (!hasHandle(A.ho) || !hasHandle(B.hi)) continue;
      const dirA = unit(A.ho)!, dirB = unit(B.hi)!;
      const a = at(A), b = at(B);
      // solve a + u·dirA = b + v·dirB
      const det = dirA[0] * -dirB[1] - dirA[1] * -dirB[0];
      if (Math.abs(det) < 1e-6) continue;
      const d = sub(b, a);
      const u = (d[0] * -dirB[1] - d[1] * -dirB[0]) / det;
      const v = (dirA[0] * d[1] - dirA[1] * d[0]) / det;
      const chord = len(d);
      if (!(u > 0 && v > 0) || u > 3 * chord || v > 3 * chord) continue;
      const turn = Math.acos(Math.max(-1, Math.min(1, -dot(dirA, dirB))));
      if (turn < (25 * Math.PI) / 180 || turn > (155 * Math.PI) / 180) continue;
      const shape = (len(A.ho) / u + len(B.hi) / v) / 2;
      out.push({ path: p, node: i, a, b, corner: add(a, mul(dirA, u)), dirA, dirB, reachA: u, reachB: v, shape });
    }
  });
  return out;
}

const chordMid = (c: BowlCurve): Vec => mul(add(c.a, c.b), 0.5);

/** The point halfway along the curve for a given shape: it slides straight toward the corner. */
export function bowlDot(c: BowlCurve, shape = c.shape): Vec {
  const m = chordMid(c);
  return add(m, mul(sub(c.corner, m), (3 * shape) / 4));
}

/** The shape for a dot dragged to `point` (the inverse of bowlDot). */
export function bowlShapeAt(c: BowlCurve, point: Vec): number {
  const m = chordMid(c);
  const axis = sub(c.corner, m);
  const s = ((4 / 3) * dot(sub(point, m), axis)) / (dot(axis, axis) || 1);
  return Math.max(BOWL_MIN, Math.min(BOWL_MAX, s));
}

/** Gives one curve a new shape by setting both of its handles. */
export function shapeBowl(paths: GlyphPath[], c: BowlCurve, shape: number): GlyphPath[] {
  return paths.map((path, p) => {
    if (p !== c.path) return path;
    const nodes = path.nodes.slice();
    const j = (c.node + 1) % nodes.length;
    nodes[c.node] = { ...nodes[c.node], ho: mul(c.dirA, shape * c.reachA) };
    nodes[j] = { ...nodes[j], hi: mul(c.dirB, shape * c.reachB) };
    return { ...path, nodes };
  });
}

// ---- the font-wide Roundness parameter --------------------------------------

/** Handle length relative to a true ellipse: 0.5 is an ellipse, 0 pinches the curves, 1 pushes toward a square. */
export function roundnessFactor(roundness: number) {
  return roundness <= 0.5 ? 0.62 + (roundness / 0.5) * 0.38 : 1 + ((roundness - 0.5) / 0.5) * 0.66;
}

export function roundnessForFactor(factor: number) {
  const r = factor <= 1 ? ((factor - 0.62) / 0.38) * 0.5 : 0.5 + ((factor - 1) / 0.66) * 0.5;
  return Math.round(Math.max(0, Math.min(1, r)) * 100) / 100;
}
