import type { Vec } from "../types/font";

/** One piece of an exported contour, in whole font units. */
export type OutlineSegment =
  | { kind: "line"; to: Vec }
  | { kind: "curve"; c1: Vec; c2: Vec; to: Vec };

export interface FittedContour {
  start: Vec;
  segments: OutlineSegment[];
}

type Bezier = [Vec, Vec, Vec, Vec];
type Tangent = "corner" | "line" | "smooth";

/** How far a fitted curve may stray from the compiled outline, in font units (before rounding to whole units). */
export const FIT_TOLERANCE = 0.4;
/** A turn sharper than this at one outline point is a corner the curves keep. */
const CORNER_COS = Math.cos((35 * Math.PI) / 180);
/** Points closer than this are added along long edges, so the fit can't bulge between them. */
const DENSE = 6;

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1]];
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1]];
const scale = (a: Vec, s: number): Vec => [a[0] * s, a[1] * s];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1];
const length = (a: Vec) => Math.hypot(a[0], a[1]);
const lerp = (a: Vec, b: Vec, t: number): Vec => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const unit = (a: Vec): Vec => {
  const l = length(a);
  return l > 1e-12 ? [a[0] / l, a[1] / l] : [0, 0];
};

function cubicAt([p0, p1, p2, p3]: Bezier, t: number): Vec {
  const mt = 1 - t;
  const a = mt * mt * mt, b = 3 * mt * mt * t, c = 3 * mt * t * t, d = t * t * t;
  return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]];
}

function firstDerivative([p0, p1, p2, p3]: Bezier, t: number): Vec {
  const mt = 1 - t;
  return add(add(scale(sub(p1, p0), 3 * mt * mt), scale(sub(p2, p1), 6 * mt * t)), scale(sub(p3, p2), 3 * t * t));
}

function secondDerivative([p0, p1, p2, p3]: Bezier, t: number): Vec {
  return add(scale(add(sub(p2, scale(p1, 2)), p0), 6 * (1 - t)), scale(add(sub(p3, scale(p2, 2)), p1), 6 * t));
}

function splitAt([p0, p1, p2, p3]: Bezier, t: number): [Bezier, Bezier] {
  const a = lerp(p0, p1, t), b = lerp(p1, p2, t), c = lerp(p2, p3, t);
  const d = lerp(a, b, t), e = lerp(b, c, t), f = lerp(d, e, t);
  return [[p0, a, d, f], [f, e, c, p3]];
}

function chordParameters(points: Vec[]): number[] {
  const u = [0];
  for (let i = 1; i < points.length; i++) u.push(u[i - 1] + length(sub(points[i], points[i - 1])));
  const total = u[u.length - 1] || 1;
  return u.map((v) => v / total);
}

/** Least-squares cubic through the points with fixed end tangents (Schneider, Graphics Gems I). */
function generate(points: Vec[], u: number[], t1: Vec, t2: Vec): Bezier {
  const first = points[0], last = points[points.length - 1];
  let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
  for (let i = 0; i < points.length; i++) {
    const t = u[i], mt = 1 - t;
    const b0 = mt * mt * mt, b1 = 3 * t * mt * mt, b2 = 3 * t * t * mt, b3 = t * t * t;
    const a1 = scale(t1, b1), a2 = scale(t2, b2);
    c00 += dot(a1, a1);
    c01 += dot(a1, a2);
    c11 += dot(a2, a2);
    const rest = sub(points[i], add(scale(first, b0 + b1), scale(last, b2 + b3)));
    x0 += dot(a1, rest);
    x1 += dot(a2, rest);
  }
  const det = c00 * c11 - c01 * c01;
  const chord = length(sub(last, first));
  let left = chord / 3, right = chord / 3;
  if (Math.abs(det) > 1e-12) {
    const l = (x0 * c11 - x1 * c01) / det, r = (c00 * x1 - c01 * x0) / det;
    // a negative or runaway handle means the fit failed: fall back to the classic third of the chord
    if (l > chord * 1e-6 && r > chord * 1e-6 && l < chord * 3 && r < chord * 3) [left, right] = [l, r];
  }
  return [first, add(first, scale(t1, left)), add(last, scale(t2, right)), last];
}

function maxError(points: Vec[], bezier: Bezier, u: number[]): [number, number] {
  let max = 0, split = Math.floor(points.length / 2);
  for (let i = 1; i < points.length - 1; i++) {
    const d = sub(cubicAt(bezier, u[i]), points[i]);
    const e = dot(d, d);
    if (e >= max) [max, split] = [e, i];
  }
  return [max, split];
}

function reparameterize(points: Vec[], u: number[], bezier: Bezier): number[] {
  return u.map((t, i) => {
    const d = sub(cubicAt(bezier, t), points[i]);
    const q1 = firstDerivative(bezier, t), q2 = secondDerivative(bezier, t);
    const den = dot(q1, q1) + dot(d, q2);
    return Math.abs(den) < 1e-12 ? t : Math.min(1, Math.max(0, t - dot(d, q1) / den));
  });
}

function fitRun(points: Vec[], t1: Vec, t2: Vec, error2: number, out: Bezier[], depth = 0) {
  if (points.length === 2) {
    const third = length(sub(points[1], points[0])) / 3;
    out.push([points[0], add(points[0], scale(t1, third)), add(points[1], scale(t2, third)), points[1]]);
    return;
  }
  let u = chordParameters(points);
  let bezier = generate(points, u, t1, t2);
  let [error, split] = maxError(points, bezier, u);
  if (error < error2) return void out.push(bezier);
  if (error < error2 * 16) {
    for (let i = 0; i < 12; i++) {
      u = reparameterize(points, u, bezier);
      bezier = generate(points, u, t1, t2);
      [error, split] = maxError(points, bezier, u);
      if (error < error2) return void out.push(bezier);
    }
  }
  if (depth > 32) return void out.push(bezier);
  const centre = unit(sub(points[split - 1], points[split + 1]));
  fitRun(points.slice(0, split + 1), t1, centre, error2, out, depth + 1);
  fitRun(points.slice(split), scale(centre, -1), t2, error2, out, depth + 1);
}

/** Direction leaving p0 along p0, p1, p2, from the quadratic through them (chord-length spacing). */
function endTangent(p0: Vec, p1: Vec, p2: Vec | undefined): Vec {
  const along = unit(sub(p1, p0));
  if (!p2) return along;
  const h1 = length(sub(p1, p0)), h2 = length(sub(p2, p1));
  if (h1 < 1e-9 || h2 < 1e-9) return along;
  const d = add(add(scale(p0, -(2 * h1 + h2) / (h1 * (h1 + h2))), scale(p1, (h1 + h2) / (h1 * h2))), scale(p2, -h1 / (h2 * (h1 + h2))));
  const t = unit(d);
  return dot(t, along) > 0.7 ? t : along;
}

/** t values in (0, 1) where the curve turns in x or in y. */
function extrema([p0, p1, p2, p3]: Bezier): number[] {
  const roots: number[] = [];
  for (const k of [0, 1] as const) {
    const a = p1[k] - p0[k], b = p2[k] - p1[k], c = p3[k] - p2[k];
    const qa = a - 2 * b + c, qb = 2 * (b - a), qc = a;
    if (Math.abs(qa) < 1e-12) {
      if (Math.abs(qb) > 1e-12) roots.push(-qc / qb);
    } else {
      const disc = qb * qb - 4 * qa * qc;
      if (disc >= 0) {
        const s = Math.sqrt(disc);
        roots.push((-qb + s) / (2 * qa), (-qb - s) / (2 * qa));
      }
    }
  }
  return roots.filter((t) => t > 1e-4 && t < 1 - 1e-4).sort((a, b) => a - b);
}

/** Splits a curve at its extremes, skipping any that sit within a unit of a node. */
function atExtrema(bezier: Bezier): Bezier[] {
  const out: Bezier[] = [];
  let rest = bezier, done = 0;
  for (const t of extrema(bezier)) {
    const local = (t - done) / (1 - done);
    const [a, b] = splitAt(rest, local);
    if (length(sub(a[3], a[0])) < 1 || length(sub(b[3], b[0])) < 1) continue;
    out.push(a);
    rest = b;
    done = t;
  }
  out.push(rest);
  return out;
}

function isStraight([p0, p1, p2, p3]: Bezier) {
  const chord = sub(p3, p0), l = length(chord);
  if (l < 1e-9) return true;
  const off = (p: Vec) => Math.abs(chord[0] * (p[1] - p0[1]) - chord[1] * (p[0] - p0[0])) / l;
  const along = (p: Vec) => dot(sub(p, p0), chord) / (l * l);
  return off(p1) < 0.15 && off(p2) < 0.15 && along(p1) >= -0.01 && along(p2) <= 1.01 && along(p1) <= 1.01 && along(p2) >= -0.01;
}

const same = (a: Vec, b: Vec) => a[0] === b[0] && a[1] === b[1];

/**
 * Turns a compiled outline (a closed polygon sampled finely from the pen's shape) back into
 * lines and cubic curves: corners stay sharp, long edges stay straight, every curve stays
 * within FIT_TOLERANCE of the polygon and gets a node at each horizontal and vertical extreme.
 */
export function fitContour(polygon: Vec[], tolerance = FIT_TOLERANCE): FittedContour | null {
  const p: Vec[] = [];
  for (const v of polygon) if (!p.length || length(sub(v, p[p.length - 1])) > 1e-6) p.push(v);
  while (p.length > 1 && length(sub(p[0], p[p.length - 1])) <= 1e-6) p.pop();
  const n = p.length;
  if (n < 3) return null;
  const at = (i: number) => p[((i % n) + n) % n];
  const edge = Array.from({ length: n }, (_, i) => length(sub(at(i + 1), p[i])));
  const straight = edge.map((l, i) => l > 12 && (l > 60 || l > 2.5 * Math.max(edge[(i - 1 + n) % n], edge[(i + 1) % n])));
  const kind: (Tangent | null)[] = p.map((_, i) => {
    if (dot(unit(sub(p[i], at(i - 1))), unit(sub(at(i + 1), p[i]))) < CORNER_COS) return "corner";
    return straight[i] || straight[(i - 1 + n) % n] ? "line" : null;
  });
  // Smooth stretches need at least two nodes to close a loop: add the outline's extremes.
  if (kind.filter(Boolean).length < 2) {
    const pick = (score: (v: Vec) => number) => p.reduce((best, v, i) => (score(v) < score(p[best]) ? i : best), 0);
    for (const i of [pick((v) => v[0]), pick((v) => -v[1]), pick((v) => -v[0]), pick((v) => v[1])]) kind[i] ??= "smooth";
  }
  const breaks = kind.flatMap((k, i) => (k ? [i] : []));
  if (breaks.length < 2) return { start: p[0], segments: p.slice(1).map((to) => ({ kind: "line" as const, to })) };

  const error2 = tolerance * tolerance;
  const beziers: (Bezier | Vec)[] = []; // a Vec is a straight line to that point
  for (let k = 0; k < breaks.length; k++) {
    const b = breaks[k];
    const e = k + 1 < breaks.length ? breaks[k + 1] : breaks[0] + n;
    const run: Vec[] = [];
    for (let i = b; i <= e; i++) run.push(at(i));
    if (run.length === 2) {
      beziers.push(run[1]);
      continue;
    }
    const startTangent = (): Vec => {
      if (kind[b] === "line" && straight[(b - 1 + n) % n]) return unit(sub(at(b), at(b - 1)));
      if (kind[b] === "smooth") return unit(sub(at(b + 1), at(b - 1)));
      return endTangent(run[0], run[1], run[2]);
    };
    const endTangentBack = (): Vec => {
      const ei = e % n;
      if (kind[ei] === "line" && straight[ei]) return unit(sub(at(e), at(e + 1)));
      if (kind[ei] === "smooth") return unit(sub(at(e - 1), at(e + 1)));
      const m = run.length;
      return endTangent(run[m - 1], run[m - 2], run[m - 3]);
    };
    const dense: Vec[] = [run[0]];
    for (let i = 1; i < run.length; i++) {
      const steps = Math.ceil(length(sub(run[i], run[i - 1])) / DENSE);
      for (let s = 1; s < steps; s++) dense.push(lerp(run[i - 1], run[i], s / steps));
      dense.push(run[i]);
    }
    const fitted: Bezier[] = [];
    fitRun(dense, startTangent(), endTangentBack(), error2, fitted);
    for (const bezier of fitted) for (const piece of atExtrema(bezier)) beziers.push(isStraight(piece) ? piece[3] : piece);
  }

  const segments: OutlineSegment[] = beziers.map((s) =>
    s.length === 2 ? { kind: "line", to: s } : { kind: "curve", c1: s[1], c2: s[2], to: s[3] });
  return { start: p[breaks[0]], segments };
}

/**
 * A fitted contour moved right by dx and snapped to whole font units, as fonts store it.
 * Pieces that rounding shrinks to nothing are dropped, and so is a last line back to the start.
 */
export function inWholeUnits(contour: FittedContour, dx = 0): FittedContour | null {
  const place = (v: Vec): Vec => [Math.round(v[0] + dx), Math.round(v[1])];
  const start = place(contour.start);
  const segments: OutlineSegment[] = [];
  let pen = start;
  for (const s of contour.segments) {
    const to = place(s.to);
    if (s.kind === "line") {
      if (!same(to, pen)) segments.push({ kind: "line", to });
    } else {
      const c1 = place(s.c1), c2 = place(s.c2);
      if (same(to, pen) && same(c1, pen) && same(c2, pen)) continue;
      segments.push({ kind: "curve", c1, c2, to });
    }
    pen = to;
  }
  const last = segments[segments.length - 1];
  if (last?.kind === "line" && same(last.to, start)) segments.pop();
  return segments.length >= 2 ? { start, segments } : null;
}
