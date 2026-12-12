import type { Bounds, FontDoc, GlyphPath, NodeRef, Params, PathNode, Vec } from "../../types/font";
import { flattenPath, forwardPoint, inversePoint, roundTenth } from "./geometry";
import type { Handle, Cand, Guide, LineGuide, SnapSet } from "../../types/glyphs";
import { MIN_SIZE } from "../../constants/editor";

const w = (b: Bounds) => b.maxX - b.minX;
const h = (b: Bounds) => b.maxY - b.minY;

/** Picks the closest candidate for any of the probes, returning the correction. */
function bestSnap(probes: { v: number; middle: boolean }[], cands: Cand[], thr: number, middleToLines = false): { d: number; cand: Cand } | null {
  let best: { d: number; cand: Cand; score: number } | null = null;
  for (const p of probes)
    for (const c of cands) {
      // middles meet middles and edges meet edges: a letter's middle on the baseline means nothing
      const midCand = !!c.middleOnly;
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

/** The spot on a polyline closest to p, and the segment it's on. */
function nearestOnLine(line: Vec[], p: Vec): { at: Vec; d: number } {
  if (line.length === 1) return { at: line[0], d: Math.hypot(p[0] - line[0][0], p[1] - line[0][1]) };
  let best = { at: line[0], d: Infinity };
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1];
    const vx = b[0] - a[0], vy = b[1] - a[1];
    const l2 = vx * vx + vy * vy;
    const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2)) : 0;
    const at: Vec = [a[0] + t * vx, a[1] + t * vy];
    const d = Math.hypot(p[0] - at[0], p[1] - at[1]);
    if (d < best.d) best = { at, d };
  }
  return best;
}

/** Where a line crosses a nearby guide (a metric, another point's x or y), if one is close: the most useful spot on it. */
function crossing(line: Vec[], p: Vec, snap: SnapSet, reach: number): { at: Vec; guide: LineGuide } | null {
  let best: { at: Vec; guide: LineGuide; d: number } | null = null;
  const consider = (axis: "x" | "y", cands: Cand[]) => {
    const i = axis === "x" ? 0 : 1, j = 1 - i;
    for (const c of cands) {
      if (c.middleOnly || Math.abs(c.at - p[i]) > snap.threshold) continue;
      for (let k = 0; k < line.length - 1; k++) {
        const a = line[k], b = line[k + 1];
        if ((a[i] - c.at) * (b[i] - c.at) > 0 || a[i] === b[i]) continue;
        const t = (c.at - a[i]) / (b[i] - a[i]);
        const at: Vec = [0, 0];
        at[i] = c.at;
        at[j] = a[j] + t * (b[j] - a[j]);
        const d = Math.hypot(p[0] - at[0], p[1] - at[1]);
        if (d <= reach && (!best || d < best.d)) best = { at, guide: { axis, at: c.at, label: c.label }, d };
      }
    }
  };
  consider("y", snap.ys);
  consider("x", snap.xs);
  return best;
}

/**
 * Where a point being dragged or placed lands: exactly on another point, else on a centre line (where it crosses a
 * guide, if one is near), else on the nearest guide on each axis.
 */
export function snapPointDelta([x, y]: Vec, [dx, dy]: Vec, snap: SnapSet): { delta: Vec; guides: Guide[] } {
  const p: Vec = [x + dx, y + dy];
  const reach = snap.pointThreshold ?? snap.threshold;
  let node: { at: Vec; path: number; d: number } | null = null;
  for (const q of snap.points ?? []) {
    const d = Math.hypot(q.at[0] - p[0], q.at[1] - p[1]);
    if (d <= reach && (!node || d < node.d)) node = { ...q, d };
  }
  if (node) return { delta: [node.at[0] - x, node.at[1] - y], guides: [{ axis: "point", x: node.at[0], y: node.at[1], on: "node", path: node.path }] };
  let onLine: { at: Vec; d: number; path: number; points: Vec[] } | null = null;
  for (const line of snap.lines ?? []) {
    const n = nearestOnLine(line.points, p);
    if (n.d <= reach && (!onLine || n.d < onLine.d)) onLine = { ...n, path: line.path, points: line.points };
  }
  if (onLine) {
    const cross = crossing(onLine.points, p, snap, reach * 2);
    const at = cross?.at ?? onLine.at;
    const guides: Guide[] = [{ axis: "point", x: at[0], y: at[1], on: "path", path: onLine.path }];
    if (cross) guides.push(cross.guide);
    return { delta: [at[0] - x, at[1] - y], guides };
  }
  const sy = bestSnap([{ v: y + dy, middle: false }], snap.ys, snap.threshold);
  const sx = bestSnap([{ v: x + dx, middle: false }], snap.xs, snap.threshold);
  const guides: Guide[] = [];
  if (sy) guides.push({ axis: "y", at: sy.cand.at, label: sy.cand.label });
  if (sx) guides.push({ axis: "x", at: sx.cand.at, label: sx.cand.label });
  return { delta: [sx ? sx.cand.at - x : dx, sy ? sy.cand.at - y : dy], guides };
}

/** The nearest of the eight directions 45° apart, and how far along it the drag goes (its projection). */
export function lockAngle([dx, dy]: Vec): { delta: Vec; dir: Vec; t: number } {
  const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  const dir: Vec = [Math.round(Math.cos(a) * 1e12) / 1e12, Math.round(Math.sin(a) * 1e12) / 1e12];
  const t = dx * dir[0] + dy * dir[1];
  return { delta: [dir[0] * t, dir[1] * t], dir, t };
}

/**
 * Snapping for a point Shift keeps on a line through (x, y): only spots on that line count. Where it meets a guide, a
 * stroke, or passes through another point.
 */
export function snapAlongRay([x, y]: Vec, dir: Vec, t: number, snap: SnapSet): { t: number; guides: Guide[] } {
  const reach = snap.pointThreshold ?? snap.threshold;
  let best: { t: number; d: number; guides: Guide[] } | null = null;
  const offer = (tc: number, limit: number, guides: Guide[]) => {
    const d = Math.abs(tc - t);
    if (d <= limit && (!best || d < best.d)) best = { t: tc, d, guides };
  };
  const at = (tc: number): Vec => [x + dir[0] * tc, y + dir[1] * tc];
  for (const q of snap.points ?? []) {
    const rel: Vec = [q.at[0] - x, q.at[1] - y];
    const along = rel[0] * dir[0] + rel[1] * dir[1];
    if (Math.abs(rel[0] * dir[1] - rel[1] * dir[0]) < 0.5) { const p = at(along); offer(along, reach, [{ axis: "point", x: p[0], y: p[1], on: "node", path: q.path }]); }
  }
  for (const line of snap.lines ?? []) {
    const pts = line.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const ex = b[0] - a[0], ey = b[1] - a[1];
      const den = dir[0] * ey - dir[1] * ex;
      if (Math.abs(den) < 1e-9) continue;
      const tc = ((a[0] - x) * ey - (a[1] - y) * ex) / den;
      const s = ((a[0] - x) * dir[1] - (a[1] - y) * dir[0]) / den;
      if (s < 0 || s > 1) continue;
      const p = at(tc);
      offer(tc, reach, [{ axis: "point", x: p[0], y: p[1], on: "path", path: line.path }]);
    }
  }
  if (Math.abs(dir[1]) > 1e-9) for (const c of snap.ys) if (!c.middleOnly) offer((c.at - y) / dir[1], snap.threshold, [{ axis: "y", at: c.at, label: c.label }]);
  if (Math.abs(dir[0]) > 1e-9) for (const c of snap.xs) if (!c.middleOnly) offer((c.at - x) / dir[0], snap.threshold, [{ axis: "x", at: c.at, label: c.label }]);
  const found = best as { t: number; guides: Guide[] } | null;
  return { t: found?.t ?? t, guides: [{ axis: "ray", x, y, dx: dir[0], dy: dir[1] }, ...(found?.guides ?? [])] };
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
    if (opts.shift) {
      // shift keeps the move at 0°, 45° or 90°; snapping only slides it along that line
      const { dir, t } = lockAngle([dx, dy]);
      let move = t, best = Infinity;
      if (snap) {
        const probes = (lo: number, hi: number) => [{ v: lo, middle: false }, { v: hi, middle: false }, { v: (lo + hi) / 2, middle: true }];
        const along = (k: 0 | 1, probe: { v: number; middle: boolean }[], cands: Cand[], label: "x" | "y") => {
          if (Math.abs(dir[k]) < 1e-9) return;
          for (const p of probe) for (const c of cands) {
            if (!!c.middleOnly !== p.middle && !(p.middle && snap.middleToLines)) continue;
            const tc = (c.at - p.v) / dir[k];
            const d = Math.abs(tc - t);
            if (d <= snap.threshold && d < best) { best = d; move = tc; guides.length = 0; guides.push({ axis: label, at: c.at, label: c.label }); }
          }
        };
        along(1, probes(b0.minY, b0.maxY), snap.ys, "y");
        along(0, probes(b0.minX, b0.maxX), snap.xs, "x");
      }
      guides.unshift({ axis: "ray", x: (b0.minX + b0.maxX) / 2, y: (b0.minY + b0.maxY) / 2, dx: dir[0], dy: dir[1] });
      const mx = dir[0] * move, my = dir[1] * move;
      return { box: { minX: b0.minX + mx, maxX: b0.maxX + mx, minY: b0.minY + my, maxY: b0.maxY + my }, guides };
    }
    let box = { minX: b0.minX + dx, maxX: b0.maxX + dx, minY: b0.minY + dy, maxY: b0.maxY + dy };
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
  if (snap && snapX) {
    const edge = snapValue(movesE ? maxX : minX, snap.xs, snap.threshold);
    if (edge) {
      if (movesE) maxX = edge.v;
      else minX = edge.v;
      guides.push({ axis: "x", at: edge.v, label: edge.cand.label });
    }
  }
  if (snap && snapY) {
    const edge = snapValue(movesN ? maxY : minY, snap.ys, snap.threshold);
    if (edge) {
      if (movesN) maxY = edge.v;
      else minY = edge.v;
      guides.push({ axis: "y", at: edge.v, label: edge.cand.label });
    }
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
        const out: PathNode = { ...n, x: roundTenth(x), y: roundTenth(y) };
        if (n.hi) {
          const [hx, hy] = through(n.x + n.hi[0], n.y + n.hi[1]);
          out.hi = [roundTenth(hx - x), roundTenth(hy - y)];
        }
        if (n.ho) {
          const [hx, hy] = through(n.x + n.ho[0], n.y + n.ho[1]);
          out.ho = [roundTenth(hx - x), roundTenth(hy - y)];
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
    xs.push({ at: b.minX, label: "edge" }, { at: b.maxX, label: "edge" }, { at: (b.minX + b.maxX) / 2, label: "centre", middleOnly: true });
    ys.push({ at: b.minY, label: "edge" }, { at: b.maxY, label: "edge" }, { at: (b.minY + b.maxY) / 2, label: "middle", middleOnly: true });
  }
  if (parts.length > 1) {
    const all = parts.reduce((a, b) => ({ minX: Math.min(a.minX, b.minX), maxX: Math.max(a.maxX, b.maxX), minY: Math.min(a.minY, b.minY), maxY: Math.max(a.maxY, b.maxY) }));
    xs.push({ at: (all.minX + all.maxX) / 2, label: "centre", middleOnly: true });
  }
  return { xs, ys };
}

/** A subset keeps full paths verbatim; fragments behave as open, straight strokes. */
export function pathFragment(path: GlyphPath, keep: (index: number) => boolean): GlyphPath | null {
  const picked = path.nodes.filter((_, n) => keep(n));
  if (!picked.length) return null;
  if (picked.length === path.nodes.length) return path;
  return { ...path, closed: false, nodes: picked.map(({ x, y }) => ({ x, y })) };
}

export function editNodeAt(paths: GlyphPath[], ref: NodeRef, edit: (node: PathNode, path: GlyphPath) => PathNode): GlyphPath[] {
  return paths.map((path, p) => p === ref.p
    ? { ...path, nodes: path.nodes.map((node, n) => n === ref.n ? edit(node, path) : node) }
    : path);
}

export function moveHandle(node: PathNode, key: "hi" | "ho", [dx, dy]: Vec, rounding: "integer" | "tenth", couple: boolean): PathNode {
  const round = rounding === "integer" ? Math.round : roundTenth;
  const [x, y] = node[key] ?? [0, 0];
  const next: Vec = [round(x + dx), round(y + dy)];
  const out = { ...node, [key]: next };
  const opposite = key === "hi" ? "ho" : "hi";
  const old = node[opposite];
  if (old && node.corner !== true && couple) {
    const length = Math.hypot(...old);
    const norm = Math.hypot(...next) || 1;
    const mirrored: Vec = [(-next[0] / norm) * length, (-next[1] / norm) * length];
    out[opposite] = rounding === "integer" ? [Math.round(mirrored[0]), Math.round(mirrored[1])] : mirrored;
  }
  return out;
}

export function handlePosition(h: Handle, { x0, x1, y0, y1 }: { x0: number; x1: number; y0: number; y1: number }): Vec {
  return [
    h.includes("w") ? x0 : h.includes("e") ? x1 : (x0 + x1) / 2,
    h.includes("n") ? y0 : h.includes("s") ? y1 : (y0 + y1) / 2,
  ];
}

export function handleCursor(h: Exclude<Handle, "move">) {
  if (h === "n" || h === "s") return "ns-resize";
  if (h === "e" || h === "w") return "ew-resize";
  return h === "nw" || h === "se" ? "nwse-resize" : "nesw-resize";
}
