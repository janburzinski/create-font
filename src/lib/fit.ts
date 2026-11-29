import type { GlyphPath, PathNode, Vec } from "../types/font";
import { uid } from "./id";

type Bez = [Vec, Vec, Vec, Vec];
interface FitSeg {
  bez: Bez;
  /** index of the end point in the source points */
  end: number;
}

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1]];
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Vec, s: number): Vec => [a[0] * s, a[1] * s];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1];
const len = (a: Vec) => Math.hypot(a[0], a[1]);
const unit = (a: Vec): Vec => {
  const l = len(a);
  return l > 1e-9 ? [a[0] / l, a[1] / l] : [0, 0];
};

function q(b: Bez, t: number): Vec {
  const mt = 1 - t;
  return [
    mt * mt * mt * b[0][0] + 3 * mt * mt * t * b[1][0] + 3 * mt * t * t * b[2][0] + t * t * t * b[3][0],
    mt * mt * mt * b[0][1] + 3 * mt * mt * t * b[1][1] + 3 * mt * t * t * b[2][1] + t * t * t * b[3][1],
  ];
}
function qPrime(b: Bez, t: number): Vec {
  const mt = 1 - t;
  return add(add(mul(sub(b[1], b[0]), 3 * mt * mt), mul(sub(b[2], b[1]), 6 * mt * t)), mul(sub(b[3], b[2]), 3 * t * t));
}
function qPrimePrime(b: Bez, t: number): Vec {
  return add(mul(add(sub(b[2], mul(b[1], 2)), b[0]), 6 * (1 - t)), mul(add(sub(b[3], mul(b[2], 2)), b[1]), 6 * t));
}

function chordParams(pts: Vec[]): number[] {
  const u = [0];
  for (let i = 1; i < pts.length; i++) u.push(u[i - 1] + len(sub(pts[i], pts[i - 1])));
  const total = u[u.length - 1] || 1;
  return u.map((x) => x / total);
}

function generate(pts: Vec[], u: number[], t1: Vec, t2: Vec): Bez {
  const first = pts[0], last = pts[pts.length - 1];
  const C = [[0, 0], [0, 0]];
  const X = [0, 0];
  for (let i = 0; i < pts.length; i++) {
    const t = u[i], mt = 1 - t;
    const a0 = mul(t1, 3 * t * mt * mt);
    const a1 = mul(t2, 3 * t * t * mt);
    C[0][0] += dot(a0, a0);
    C[0][1] += dot(a0, a1);
    C[1][1] += dot(a1, a1);
    const tmp = sub(pts[i], add(mul(first, mt * mt * mt + 3 * t * mt * mt), mul(last, 3 * t * t * mt + t * t * t)));
    X[0] += dot(a0, tmp);
    X[1] += dot(a1, tmp);
  }
  C[1][0] = C[0][1];
  const det = C[0][0] * C[1][1] - C[1][0] * C[0][1];
  const detC0X = C[0][0] * X[1] - C[1][0] * X[0];
  const detXC1 = X[0] * C[1][1] - X[1] * C[0][1];
  let al = det === 0 ? 0 : detXC1 / det;
  let ar = det === 0 ? 0 : detC0X / det;
  const seg = len(sub(last, first));
  const eps = 1e-6 * seg;
  if (al < eps || ar < eps) al = ar = seg / 3;
  return [first, add(first, mul(t1, al)), add(last, mul(t2, ar)), last];
}

function maxError(pts: Vec[], b: Bez, u: number[]): [number, number] {
  let max = 0;
  let split = Math.floor(pts.length / 2);
  for (let i = 1; i < pts.length - 1; i++) {
    const d = sub(q(b, u[i]), pts[i]);
    const e = dot(d, d);
    if (e >= max) {
      max = e;
      split = i;
    }
  }
  return [max, split];
}

function reparam(b: Bez, pts: Vec[], u: number[]) {
  return u.map((t, i) => {
    const d = sub(q(b, t), pts[i]);
    const p1 = qPrime(b, t);
    const p2 = qPrimePrime(b, t);
    const num = dot(d, p1);
    const den = dot(p1, p1) + dot(d, p2);
    return den === 0 ? t : Math.max(0, Math.min(1, t - num / den));
  });
}

function fitCubic(pts: Vec[], offset: number, t1: Vec, t2: Vec, err2: number, out: FitSeg[], depth = 0) {
  if (pts.length === 2) {
    const d = len(sub(pts[1], pts[0])) / 3;
    out.push({ bez: [pts[0], add(pts[0], mul(t1, d)), add(pts[1], mul(t2, d)), pts[1]], end: offset + 1 });
    return;
  }
  let u = chordParams(pts);
  let b = generate(pts, u, t1, t2);
  let [e, split] = maxError(pts, b, u);
  if (e < err2) {
    out.push({ bez: b, end: offset + pts.length - 1 });
    return;
  }
  if (e < err2 * 4) {
    for (let i = 0; i < 16; i++) {
      u = reparam(b, pts, u);
      b = generate(pts, u, t1, t2);
      [e, split] = maxError(pts, b, u);
      if (e < err2) {
        out.push({ bez: b, end: offset + pts.length - 1 });
        return;
      }
    }
  }
  if (depth > 40) {
    out.push({ bez: b, end: offset + pts.length - 1 });
    return;
  }
  let centre = sub(pts[split - 1], pts[split + 1]);
  if (len(centre) < 1e-9) centre = [-(pts[split - 1][1] - pts[split][1]), pts[split - 1][0] - pts[split][0]];
  const tc = unit(centre);
  fitCubic(pts.slice(0, split + 1), offset, t1, tc, err2, out, depth + 1);
  fitCubic(pts.slice(split), offset + split, mul(tc, -1), t2, err2, out, depth + 1);
}

function tangentAt(pts: Vec[], i: number, forward: boolean, reach: number): Vec {
  const p = pts[i];
  const step = forward ? 1 : -1;
  for (let j = i + step; j >= 0 && j < pts.length; j += step) {
    if (len(sub(pts[j], p)) >= reach || j === 0 || j === pts.length - 1) return unit(sub(pts[j], p));
  }
  return [1, 0];
}

function dedupe(pts: Vec[], min: number, extra?: number[]): { pts: Vec[]; idx: number[] } {
  const out: Vec[] = [];
  const idx: number[] = [];
  pts.forEach((p, i) => {
    const prev = out[out.length - 1];
    if (prev && len(sub(p, prev)) < min && i !== pts.length - 1) return;
    if (prev && len(sub(p, prev)) < 1e-6) return;
    out.push(p);
    idx.push(extra ? extra[i] : i);
  });
  return { pts: out, idx };
}

/** Indices where the line turns sharply, using chords of a fixed reach. */
function findCorners(pts: Vec[], reach: number, deg: number): number[] {
  const corners: number[] = [];
  const cos = Math.cos((deg * Math.PI) / 180);
  for (let i = 1; i < pts.length - 1; i++) {
    const a = tangentAt(pts, i, false, reach);
    const b = tangentAt(pts, i, true, reach);
    // a points backward, b forward: a straight line gives dot = -1
    const turn = -dot(a, b);
    if (turn < cos) corners.push(i);
  }
  // keep the sharpest index of each cluster
  const picked: number[] = [];
  let cluster: number[] = [];
  const sharpness = (i: number) => dot(tangentAt(pts, i, false, reach), tangentAt(pts, i, true, reach));
  const flush = () => {
    if (!cluster.length) return;
    picked.push(cluster.reduce((best, i) => (sharpness(i) > sharpness(best) ? i : best), cluster[0]));
    cluster = [];
  };
  for (const c of corners) {
    if (cluster.length && len(sub(pts[c], pts[cluster[cluster.length - 1]])) > reach) flush();
    cluster.push(c);
  }
  flush();
  return picked;
}

function segsToNodes(pieces: FitSeg[][], pressures?: number[]): PathNode[] {
  const nodes: PathNode[] = [];
  const pAt = (i: number) => (pressures ? pressures[Math.max(0, Math.min(pressures.length - 1, i))] : undefined);
  pieces.forEach((segs, pi) => {
    segs.forEach((s, si) => {
      if (!nodes.length) {
        const n: PathNode = { x: s.bez[0][0], y: s.bez[0][1] };
        const p = pAt(0);
        if (p != null) n.p = p;
        nodes.push(n);
      }
      const prev = nodes[nodes.length - 1];
      prev.ho = sub(s.bez[1], s.bez[0]);
      const n: PathNode = { x: s.bez[3][0], y: s.bez[3][1], hi: sub(s.bez[2], s.bez[3]) };
      const p = pAt(s.end);
      if (p != null) n.p = p;
      if (si === segs.length - 1 && pi < pieces.length - 1) n.corner = true;
      nodes.push(n);
    });
  });
  for (const n of nodes) {
    n.x = Math.round(n.x * 10) / 10;
    n.y = Math.round(n.y * 10) / 10;
    if (n.hi) n.hi = [Math.round(n.hi[0] * 10) / 10, Math.round(n.hi[1] * 10) / 10];
    if (n.ho) n.ho = [Math.round(n.ho[0] * 10) / 10, Math.round(n.ho[1] * 10) / 10];
  }
  return nodes;
}

export interface InkPoint {
  x: number;
  y: number;
  p?: number;
}

/** Turns a handwritten point stream into an editable skeleton path. */
export function strokeFromInk(raw: InkPoint[], tolerance = 4, minLength = 6): GlyphPath | null {
  if (!raw.length) return null;
  // light smoothing against hand jitter
  const sm: Vec[] = raw.map((p, i) => {
    if (i === 0 || i === raw.length - 1) return [p.x, p.y];
    const a = raw[i - 1], c = raw[i + 1];
    return [(a.x + 2 * p.x + c.x) / 4, (a.y + 2 * p.y + c.y) / 4];
  });
  const pressureRaw = raw.map((p) => p.p);
  const hasPressure = pressureRaw.some((p) => p != null);
  const { pts, idx } = dedupe(sm, 2);
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += len(sub(pts[i], pts[i - 1]));
  const pAvg = hasPressure ? avg(pressureRaw.filter((p): p is number => p != null)) : undefined;
  if (pts.length < 2 || total < minLength) {
    const n: PathNode = { x: Math.round(sm[0][0]), y: Math.round(sm[0][1]) };
    if (pAvg != null) n.p = pAvg;
    return { id: uid(), kind: "stroke", closed: false, nodes: [n] };
  }
  // pressure per kept point, averaged over a small window
  const pressures = hasPressure
    ? idx.map((i) => {
        const win = pressureRaw.slice(Math.max(0, i - 2), i + 3).filter((p): p is number => p != null);
        return Math.round(avg(win) * 100) / 100;
      })
    : undefined;
  const corners = findCorners(pts, 14, 58);
  const cuts = [0, ...corners, pts.length - 1];
  const pieces: FitSeg[][] = [];
  for (let c = 0; c < cuts.length - 1; c++) {
    const a = cuts[c], b = cuts[c + 1];
    if (b <= a) continue;
    const slice = pts.slice(a, b + 1);
    const segs: FitSeg[] = [];
    const t1 = tangentAt(slice, 0, true, 10);
    const t2 = tangentAt(slice, slice.length - 1, false, 10);
    fitCubic(slice, a, t1, t2, tolerance * tolerance, segs);
    pieces.push(segs);
  }
  return { id: uid(), kind: "stroke", closed: false, nodes: segsToNodes(pieces, pressures) };
}

function avg(xs: number[]) {
  return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0.5;
}

/** Fits a closed polygon (an expanded outline) with cubic curves. */
export function contourToPath(poly: Vec[], tolerance = 1.5): GlyphPath | null {
  const { pts } = dedupe(poly, 0.5);
  if (pts.length < 3) return null;
  const n = pts.length;
  // find corners on the closed ring by looking at it three times over
  const ring = [...pts, ...pts, ...pts];
  const cornerSet = new Set<number>();
  for (const c of findCorners(ring, 6, 40)) if (c >= n && c < 2 * n) cornerSet.add(c - n);
  const corners = [...cornerSet].sort((a, b) => a - b);
  const pieces: FitSeg[][] = [];
  const fitRange = (from: number, to: number, t1?: Vec, t2?: Vec) => {
    const slice: Vec[] = [];
    for (let i = from; i <= to; i++) slice.push(pts[i % n]);
    if (slice.length < 2) return;
    const segs: FitSeg[] = [];
    fitCubic(slice, from, t1 ?? tangentAt(slice, 0, true, 4), t2 ?? tangentAt(slice, slice.length - 1, false, 4), tolerance * tolerance, segs);
    pieces.push(segs);
  };
  if (corners.length === 0) {
    const half = Math.floor(n / 2);
    const tA = unit(sub(pts[1], pts[n - 1]));
    const tB = unit(sub(pts[half + 1], pts[half - 1]));
    fitRange(0, half, tA, mul(tB, -1));
    fitRange(half, n, tB, mul(tA, -1));
    const nodes = segsToNodes(pieces);
    nodes.forEach((nd) => delete nd.corner);
    return closeRing(nodes, false);
  }
  for (let c = 0; c < corners.length; c++) {
    const a = corners[c];
    const b = c === corners.length - 1 ? corners[0] + n : corners[c + 1];
    fitRange(a, b);
  }
  const nodes = segsToNodes(pieces);
  return closeRing(nodes, true);
}

function closeRing(nodes: PathNode[], cornerAtStart: boolean): GlyphPath {
  const first = nodes[0];
  const last = nodes[nodes.length - 1];
  if (nodes.length > 1 && Math.hypot(first.x - last.x, first.y - last.y) < 1) {
    if (last.hi) first.hi = last.hi;
    nodes.pop();
  }
  if (cornerAtStart) first.corner = true;
  return { id: uid(), kind: "fill", closed: true, nodes };
}
