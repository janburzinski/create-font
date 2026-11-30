import type { Bounds, FontDoc, GlyphPath, Params, PathNode, Vec } from "../types/font";
import { flattenPath, forwardPoint, inversePoint } from "./geometry";

export type Handle = "move" | "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export const HANDLES: Exclude<Handle, "move">[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

export interface Cand {
  at: number;
  label?: string;
  /** only the middle of the box may snap to it */
  middleOnly?: boolean;
}

export interface Guide {
  axis: "x" | "y";
  at: number;
  label?: string;
}

export interface SnapSet {
  xs: Cand[];
  ys: Cand[];
  /** distance in font units that still snaps */
  threshold: number;
  /** thin parts (a bar, a dot) may also put their middle on a line */
  middleToLines?: boolean;
}

export const MIN_SIZE = 12;

const w = (b: Bounds) => b.maxX - b.minX;
const h = (b: Bounds) => b.maxY - b.minY;

/** Picks the closest candidate for any of the probes, returning the correction. */
function bestSnap(probes: { v: number; middle: boolean }[], cands: Cand[], thr: number, middleToLines = false): { d: number; cand: Cand } | null {
  let best: { d: number; cand: Cand; score: number } | null = null;
  for (const p of probes)
    for (const c of cands) {
      // middles meet middles and edges meet edges: a letter's middle on the baseline means nothing
      const midCand = !!c.middleOnly || c.label === "centre" || c.label === "middle";
      if (p.middle !== midCand && !(p.middle && middleToLines)) continue;
      const d = c.at - p.v;
      if (Math.abs(d) > thr) continue;
      const centred = p.middle && midCand;
      const score = Math.abs(d) - (centred ? thr : 0);
      if (!best || score < best.score) best = { d, cand: c, score };
    }
  return best ? { d: best.d, cand: best.cand } : null;
}

function snapValue(v: number, cands: Cand[], thr: number): { v: number; cand: Cand } | null {
  const s = bestSnap([{ v, middle: false }], cands, thr);
  return s ? { v: v + s.d, cand: s.cand } : null;
}

/**
 * The box after dragging a handle by (dx, dy), with snapping.
 * Corners keep proportions unless free is set; edges stretch unless proportional is set.
 */
export function dragBox(
  b0: Bounds,
  handle: Handle,
  dx: number,
  dy: number,
  opts: { shift: boolean; fromCenter: boolean },
  snap?: SnapSet,
): { box: Bounds; guides: Guide[] } {
  const guides: Guide[] = [];
  if (handle === "move") {
    let box = { minX: b0.minX + dx, maxX: b0.maxX + dx, minY: b0.minY + dy, maxY: b0.maxY + dy };
    if (opts.shift) {
      // shift keeps the move on one axis
      if (Math.abs(dx) > Math.abs(dy)) box = { ...box, minY: b0.minY, maxY: b0.maxY };
      else box = { ...box, minX: b0.minX, maxX: b0.maxX };
    }
    if (snap) {
      const sy = bestSnap(
        [{ v: box.minY, middle: false }, { v: box.maxY, middle: false }, { v: (box.minY + box.maxY) / 2, middle: true }],
        snap.ys,
        snap.threshold,
        snap.middleToLines,
      );
      if (sy) {
        box = { ...box, minY: box.minY + sy.d, maxY: box.maxY + sy.d };
        guides.push({ axis: "y", at: sy.cand.at, label: sy.cand.label });
      }
      const sx = bestSnap(
        [{ v: box.minX, middle: false }, { v: box.maxX, middle: false }, { v: (box.minX + box.maxX) / 2, middle: true }],
        snap.xs,
        snap.threshold,
      );
      if (sx) {
        box = { ...box, minX: box.minX + sx.d, maxX: box.maxX + sx.d };
        guides.push({ axis: "x", at: sx.cand.at, label: sx.cand.label });
      }
    }
    return { box, guides };
  }

  const movesW = handle.includes("w"), movesE = handle.includes("e");
  const movesN = handle.includes("n"), movesS = handle.includes("s");
  const horizontal = movesW || movesE, vertical = movesN || movesS;
  const corner = horizontal && vertical;
  const proportional = corner ? !opts.shift : opts.shift;
  const cx = (b0.minX + b0.maxX) / 2, cy = (b0.minY + b0.maxY) / 2;
  let { minX, maxX, minY, maxY } = b0;
  if (movesE) maxX += dx;
  if (movesW) minX += dx;
  if (movesN) maxY += dy;
  if (movesS) minY += dy;

  // which axes may snap: with kept proportions only the one being dragged
  let snapX = horizontal, snapY = vertical;
  if (proportional && corner) {
    const rx = w(b0) > 0 ? Math.abs((maxX - minX) / w(b0) - 1) : 0;
    const ry = h(b0) > 0 ? Math.abs((maxY - minY) / h(b0) - 1) : 0;
    snapX = rx >= ry;
    snapY = !snapX;
  }
  let snappedX = false, snappedY = false;
  if (snap) {
    const tryX = (v: number) => snapValue(v, snap.xs.filter((c) => !c.middleOnly), snap.threshold);
    const tryY = (v: number) => snapValue(v, snap.ys.filter((c) => !c.middleOnly), snap.threshold);
    if (snapX && movesE) { const s = tryX(maxX); if (s) { maxX = s.v; snappedX = true; guides.push({ axis: "x", at: s.v, label: s.cand.label }); } }
    if (snapX && movesW) { const s = tryX(minX); if (s) { minX = s.v; snappedX = true; guides.push({ axis: "x", at: s.v, label: s.cand.label }); } }
    if (snapY && movesN) { const s = tryY(maxY); if (s) { maxY = s.v; snappedY = true; guides.push({ axis: "y", at: s.v, label: s.cand.label }); } }
    if (snapY && movesS) { const s = tryY(minY); if (s) { minY = s.v; snappedY = true; guides.push({ axis: "y", at: s.v, label: s.cand.label }); } }
  }
  if (opts.fromCenter) {
    if (movesE) minX = 2 * cx - maxX;
    if (movesW) maxX = 2 * cx - minX;
    if (movesN) minY = 2 * cy - maxY;
    if (movesS) maxY = 2 * cy - minY;
  }
  // never flip or collapse
  if (maxX - minX < MIN_SIZE) movesW ? (minX = maxX - MIN_SIZE) : (maxX = minX + MIN_SIZE);
  if (maxY - minY < MIN_SIZE) movesS ? (minY = maxY - MIN_SIZE) : (maxY = minY + MIN_SIZE);

  if (proportional && w(b0) > 0 && h(b0) > 0) {
    const sx = (maxX - minX) / w(b0);
    const sy = (maxY - minY) / h(b0);
    // the dragged axis drives the scale; an edge handle drives its own axis
    const s = corner ? (snapX ? sx : sy) : horizontal ? sx : sy;
    const nw = w(b0) * s, nh = h(b0) * s;
    const fx = opts.fromCenter || !horizontal ? 0.5 : movesE ? 0 : 1;
    const fy = opts.fromCenter || !vertical ? 0.5 : movesN ? 0 : 1;
    const ax = b0.minX + w(b0) * fx;
    const ay = b0.minY + h(b0) * fy;
    minX = ax - nw * fx;
    maxX = minX + nw;
    minY = ay - nh * fy;
    maxY = minY + nh;
    if (!snappedX && !snappedY) guides.length = 0;
  }
  return { box: { minX, maxX, minY, maxY }, guides };
}

/**
 * Maps points so that the skeleton inside the ink box b0 lands inside b1.
 * The ink box is the skeleton box grown by the pen (inset), which doesn't scale.
 */
export function boxMap(b0: Bounds, b1: Bounds, inset: number): (p: Vec) => Vec {
  const shrink = (b: Bounds, d: number) => {
    const ix = Math.min(d, w(b) / 2), iy = Math.min(d, h(b) / 2);
    return { minX: b.minX + ix, maxX: b.maxX - ix, minY: b.minY + iy, maxY: b.maxY - iy };
  };
  const s0 = shrink(b0, inset);
  const s1 = shrink(b1, inset);
  const axis = (a0: number, a1: number, c0: number, c1: number) =>
    a1 - a0 > 1e-6 ? (v: number) => c0 + (v - a0) * ((c1 - c0) / (a1 - a0)) : (v: number) => v + (c0 + c1) / 2 - (a0 + a1) / 2;
  const mx = axis(s0.minX, s0.maxX, s1.minX, s1.maxX);
  const my = axis(s0.minY, s0.maxY, s1.minY, s1.maxY);
  return ([x, y]) => [mx(x), my(y)];
}

/** Applies a map in display space to skeleton paths, keeping handles in step. */
export function mapPaths(
  paths: GlyphPath[],
  inScope: (pi: number, ni: number) => boolean,
  map: (p: Vec) => Vec,
  params: Params,
): GlyphPath[] {
  const r = (v: number) => Math.round(v * 10) / 10;
  const through = (x: number, y: number): Vec => {
    const [dx, dy] = forwardPoint(params, x, y);
    const [mx, my] = map([dx, dy]);
    return inversePoint(params, mx, my);
  };
  return paths.map((path, pi) => {
    if (!path.nodes.some((_, ni) => inScope(pi, ni))) return path;
    return {
      ...path,
      nodes: path.nodes.map((n, ni) => {
        if (!inScope(pi, ni)) return n;
        const [x, y] = through(n.x, n.y);
        const out: PathNode = { ...n, x: r(x), y: r(y) };
        if (n.hi) {
          const [hx, hy] = through(n.x + n.hi[0], n.y + n.hi[1]);
          out.hi = [r(hx - x), r(hy - y)];
        }
        if (n.ho) {
          const [hx, hy] = through(n.x + n.ho[0], n.y + n.ho[1]);
          out.ho = [r(hx - x), r(hy - y)];
        }
        return out;
      }),
    };
  });
}

export function pathsInkBounds(paths: GlyphPath[], pen: number): Bounds | null {
  let b: Bounds | null = null;
  for (const p of paths) {
    const pad = p.kind === "stroke" ? pen : 0;
    for (const [x, y] of flattenPath(p)) {
      if (!b) b = { minX: x - pad, maxX: x + pad, minY: y - pad, maxY: y + pad };
      else {
        b.minX = Math.min(b.minX, x - pad);
        b.maxX = Math.max(b.maxX, x + pad);
        b.minY = Math.min(b.minY, y - pad);
        b.maxY = Math.max(b.maxY, y + pad);
      }
    }
  }
  return b;
}

/** Lines a box can snap to: the font's guide lines, plus a few useful middles. */
export function metricCands(doc: FontDoc): Cand[] {
  const m = doc.metrics;
  return [
    { at: m.descender, label: "descender" },
    { at: 0, label: "baseline" },
    { at: m.xHeight, label: "x-height" },
    { at: m.capHeight, label: "cap height" },
    { at: m.ascender, label: "ascender" },
    { at: m.xHeight / 2, label: "x-height middle", middleOnly: true },
    { at: m.capHeight / 2, label: "cap middle", middleOnly: true },
  ];
}

/** Candidates from other parts of the glyph: their edges and centres. */
export function partCands(parts: Bounds[]): { xs: Cand[]; ys: Cand[] } {
  const xs: Cand[] = [], ys: Cand[] = [];
  for (const b of parts) {
    xs.push({ at: b.minX, label: "edge" }, { at: b.maxX, label: "edge" }, { at: (b.minX + b.maxX) / 2, label: "centre" });
    ys.push({ at: b.minY, label: "edge" }, { at: b.maxY, label: "edge" }, { at: (b.minY + b.maxY) / 2, label: "middle" });
  }
  if (parts.length > 1) {
    const all = parts.reduce((a, b) => ({ minX: Math.min(a.minX, b.minX), maxX: Math.max(a.maxX, b.maxX), minY: Math.min(a.minY, b.minY), maxY: Math.max(a.maxY, b.maxY) }));
    xs.push({ at: (all.minX + all.maxX) / 2, label: "centre" });
  }
  return { xs, ys };
}
