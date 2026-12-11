import type { GlyphPath, Params, PathNode, Vec } from "../../types/font";
import { flattenSegment, polygonArea, segIntersect } from "./geometry";
import type { Sample } from "../../types/glyphs";

const CORNER_DEG = 12;

function pressureMult(p: number | undefined, sensitivity: number) {
  if (p == null) return 1;
  const target = 0.25 + 1.5 * Math.max(0, Math.min(1, p));
  return 1 + (target - 1) * sensitivity;
}

function nodeMult(n: PathNode, params: Params) {
  return (n.w ?? 1) * pressureMult(n.p, params.pressure);
}

/**
 * The pen is an ellipse: round at zero contrast, a flat nib at full contrast,
 * with its long axis along the pen angle.
 */
interface Nib {
  ux: number;
  uy: number;
  a: number;
  b: number;
}

function makeNib(params: Params): Nib {
  const ang = (params.penAngle * Math.PI) / 180;
  const a = params.weight / 2;
  return { ux: Math.cos(ang), uy: Math.sin(ang), a, b: a * (1 - 0.94 * Math.max(0, Math.min(1, params.contrast))) };
}

/** Point on the nib whose outward normal is (nx, ny). */
function support(nib: Nib, nx: number, ny: number): Vec {
  // A = [u, u_perp] * diag(a, b); s = A (A^T n) / |A^T n|
  const pux = -nib.uy, puy = nib.ux;
  const v0 = nib.a * (nib.ux * nx + nib.uy * ny);
  const v1 = nib.b * (pux * nx + puy * ny);
  const l = Math.hypot(v0, v1) || 1;
  const c0 = (nib.a * v0) / l, c1 = (nib.b * v1) / l;
  return [nib.ux * c0 + pux * c1, nib.uy * c0 + puy * c1];
}

/** How far a polygon edge may sit inside the true curve, in font units. */
const ARC_TOLERANCE = 0.1;

/** Points for a full turn of radius r, so no edge strays more than ARC_TOLERANCE (always even). */
function arcSteps(r: number) {
  if (r <= ARC_TOLERANCE) return 16;
  const n = Math.ceil(Math.PI / Math.acos(1 - ARC_TOLERANCE / r));
  return Math.max(16, Math.min(160, n + (n % 2)));
}

/**
 * The nib's outline as a polygon. With `side` (a point on the nib, relative to its centre)
 * the polygon has a corner exactly there and opposite it: where a cap or join meets the
 * straight sides of the stroke, so the seam has no notch.
 */
function nibPolygon(nib: Nib, cx: number, cy: number, m: number, side?: Vec): Vec[] {
  const n = arcSteps(nib.a * m);
  const pux = -nib.uy, puy = nib.ux;
  const phase = side && nib.b > 1e-9
    ? Math.atan2((side[0] * pux + side[1] * puy) / (nib.b * m), (side[0] * nib.ux + side[1] * nib.uy) / (nib.a * m))
    : 0;
  const out: Vec[] = [];
  for (let i = 0; i < n; i++) {
    const t = phase + (i / n) * Math.PI * 2;
    const c0 = Math.cos(t) * nib.a * m, c1 = Math.sin(t) * nib.b * m;
    out.push([cx + nib.ux * c0 + pux * c1, cy + nib.uy * c0 + puy * c1]);
  }
  return out;
}

export function circle(cx: number, cy: number, r: number): Vec[] {
  const n = arcSteps(r);
  const out: Vec[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return out;
}

function angleBetween(ax: number, ay: number, bx: number, by: number) {
  const d = Math.max(-1, Math.min(1, ax * bx + ay * by));
  return (Math.acos(d) * 180) / Math.PI;
}

interface RunSample extends Sample {
  /** cross-section half vector, pointing to the left of travel */
  sx: number;
  sy: number;
  /** ink width across the path */
  w: number;
}

function selfIntersects(pts: Vec[], closed: boolean): boolean {
  const n = pts.length;
  if (n < 4) return false;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const minX = Math.min(a[0], b[0]), maxX = Math.max(a[0], b[0]);
    const minY = Math.min(a[1], b[1]), maxY = Math.max(a[1], b[1]);
    for (let j = i + 2; j < segs; j++) {
      if (closed && i === 0 && j === segs - 1) continue;
      const c = pts[j], d = pts[(j + 1) % n];
      if ((c[0] < minX && d[0] < minX) || (c[0] > maxX && d[0] > maxX) ||
          (c[1] < minY && d[1] < minY) || (c[1] > maxY && d[1] > maxY)) continue;
      if (segIntersect(a, b, c, d)) return true;
    }
  }
  return false;
}

function isTight(s: RunSample[], loop: boolean, nibMax: number): boolean {
  const n = s.length;
  for (let i = 0; i < n; i++) {
    if (!loop && (i === 0 || i === n - 1)) continue;
    const p = s[(i - 1 + n) % n], c = s[i], q = s[(i + 1) % n];
    const l1 = Math.hypot(c.x - p.x, c.y - p.y);
    const l2 = Math.hypot(q.x - c.x, q.y - c.y);
    if (l1 < 1e-6 || l2 < 1e-6) continue;
    const turn = (angleBetween((c.x - p.x) / l1, (c.y - p.y) / l1, (q.x - c.x) / l2, (q.y - c.y) / l2) * Math.PI) / 180;
    if (turn < 1e-4) continue;
    const radius = (l1 + l2) / 2 / turn;
    if (nibMax * c.m > radius * 0.92) return true;
  }
  return false;
}

/**
 * Expands a skeleton path into polygons that cover the pen's ink. Every
 * polygon is counter-clockwise except the counters of smooth closed loops,
 * and they are merged later with a nonzero union.
 */
export function strokePath(path: GlyphPath, params: Params): Vec[][] {
  const nodes = path.nodes;
  const out: Vec[][] = [];
  const holes = new Set<Vec[]>();
  const nib = makeNib(params);
  if (nodes.length === 0) return out;
  if (nodes.length === 1) {
    const n = nodes[0];
    const m = nodeMult(n, params);
    if (params.cap === "round") out.push(nibPolygon(nib, n.x, n.y, m));
    else {
      const r = (params.weight * m) / 2;
      out.push([[n.x - r, n.y - r], [n.x + r, n.y - r], [n.x + r, n.y + r], [n.x - r, n.y + r]]);
    }
    return out;
  }
  const closed = path.closed && nodes.length > 2;
  const segCount = closed ? nodes.length : nodes.length - 1;
  const mults = nodes.map((n) => nodeMult(n, params));
  const segs: Sample[][] = [];
  for (let i = 0; i < segCount; i++) {
    const j = (i + 1) % nodes.length;
    segs.push(flattenSegment(nodes[i], nodes[j], mults[i], mults[j]));
  }

  const corners: boolean[] = new Array(nodes.length).fill(false);
  for (let i = 0; i < nodes.length; i++) {
    if (!closed && (i === 0 || i === nodes.length - 1)) continue;
    const forced = nodes[i].corner;
    if (forced === true) corners[i] = true;
    else if (forced === false) corners[i] = false;
    else {
      const prev = segs[(i - 1 + segCount) % segCount];
      const next = segs[i % segCount];
      const a = prev[prev.length - 1], b = next[0];
      corners[i] = angleBetween(a.tx, a.ty, b.tx, b.ty) > CORNER_DEG;
    }
  }

  // split into runs of smoothly connected segments
  const runs: { samples: Sample[]; loop: boolean }[] = [];
  let order: number[] = [];
  for (let i = 0; i < segCount; i++) order.push(i);
  if (closed) {
    const first = corners.findIndex((c) => c);
    if (first > 0) order = [...order.slice(first), ...order.slice(0, first)];
  }
  const anyCorner = corners.some((c) => c);
  let current: Sample[] = [];
  for (const si of order) {
    if (current.length && corners[si]) {
      runs.push({ samples: current, loop: false });
      current = [];
    }
    const seg = segs[si];
    if (!current.length) current.push(...seg);
    else {
      const last = current[current.length - 1];
      const first = seg[0];
      const tx = last.tx + first.tx, ty = last.ty + first.ty;
      const l = Math.hypot(tx, ty) || 1;
      current[current.length - 1] = { ...last, tx: tx / l, ty: ty / l };
      current.push(...seg.slice(1));
    }
  }
  if (current.length) runs.push({ samples: current, loop: closed && !anyCorner });

  const runData: RunSample[][] = [];
  for (const run of runs) {
    let s = run.samples;
    if (run.loop && s.length > 2) {
      const f = s[0], l = s[s.length - 1];
      if (Math.hypot(f.x - l.x, f.y - l.y) < 1e-6) {
        const tx = f.tx + l.tx, ty = f.ty + l.ty;
        const len = Math.hypot(tx, ty) || 1;
        s = s.slice(0, -1);
        s[0] = { ...s[0], tx: tx / len, ty: ty / len };
      }
    }
    const clean: RunSample[] = [];
    for (const p of s) {
      const prev = clean[clean.length - 1];
      if (prev && Math.hypot(p.x - prev.x, p.y - prev.y) < 0.05) continue;
      const nx = -p.ty, ny = p.tx;
      const [sx, sy] = support(nib, nx, ny);
      clean.push({ ...p, sx: sx * p.m, sy: sy * p.m, w: 2 * Math.abs(sx * nx + sy * ny) * p.m });
    }
    runData.push(clean);
    if (clean.length < 2) {
      if (clean.length === 1) out.push(nibPolygon(nib, clean[0].x, clean[0].y, clean[0].m));
      continue;
    }
    const L: Vec[] = clean.map((p) => [p.x + p.sx, p.y + p.sy]);
    const R: Vec[] = clean.map((p) => [p.x - p.sx, p.y - p.sy]);
    const triangulate = isTight(clean, run.loop, nib.a) ||
      selfIntersects(clean.map((p) => [p.x, p.y]), run.loop) ||
      (nib.b < nib.a * 0.98 && (selfIntersects(L, run.loop) || selfIntersects(R, run.loop)));
    if (!triangulate) {
      if (run.loop) {
        const outer = Math.abs(polygonArea(L)) > Math.abs(polygonArea(R)) ? L : R;
        const inner = outer === L ? R : L;
        out.push(outer);
        const hole = polygonArea(inner) > 0 ? inner.slice().reverse() : inner;
        holes.add(hole);
        out.push(hole);
      } else {
        out.push([...L, ...R.slice().reverse()]);
      }
    } else {
      const n = clean.length;
      const steps = run.loop ? n : n - 1;
      for (let i = 0; i < steps; i++) {
        const j = (i + 1) % n;
        out.push([L[i], L[j], R[j]]);
        out.push([L[i], R[j], R[i]]);
      }
    }
  }

  if (!closed) {
    const firstRun = runData[0];
    const lastRun = runData[runData.length - 1];
    if (firstRun?.length && lastRun?.length) {
      addCap(out, firstRun[0], true, params, nib);
      addCap(out, lastRun[lastRun.length - 1], false, params, nib);
    }
  }

  for (let r = 0; r < runData.length; r++) {
    const a = runData[r];
    const b = closed && anyCorner ? runData[(r + 1) % runData.length] : runData[r + 1];
    if (!a?.length || !b?.length) continue;
    addJoin(out, a[a.length - 1], b[0], params, nib);
  }
  return out.map((poly) => (holes.has(poly) ? poly : orientPositive(poly)));
}

function addCap(out: Vec[][], s: RunSample, start: boolean, params: Params, nib: Nib) {
  if (params.cap === "round") out.push(nibPolygon(nib, s.x, s.y, s.m, [s.sx, s.sy]));
  else if (params.cap === "square") {
    const e = (start ? -1 : 1) * (s.w / 2);
    const ex = s.tx * e, ey = s.ty * e;
    out.push([[s.x + s.sx, s.y + s.sy], [s.x + s.sx + ex, s.y + s.sy + ey], [s.x - s.sx + ex, s.y - s.sy + ey], [s.x - s.sx, s.y - s.sy]]);
  }
}

function addJoin(out: Vec[][], a: RunSample, b: RunSample, params: Params, nib: Nib) {
  const p: Vec = [b.x, b.y];
  if (params.join === "round") {
    out.push(nibPolygon(nib, b.x, b.y, Math.max(a.m, b.m), b.m >= a.m ? [b.sx, b.sy] : [a.sx, a.sy]));
    return;
  }
  const aL: Vec = [a.x + a.sx, a.y + a.sy];
  const aR: Vec = [a.x - a.sx, a.y - a.sy];
  const bL: Vec = [b.x + b.sx, b.y + b.sy];
  const bR: Vec = [b.x - b.sx, b.y - b.sy];
  out.push([p, aL, bL]);
  out.push([p, aR, bR]);
  if (params.join === "miter") {
    const cross = a.tx * b.ty - a.ty * b.tx;
    if (Math.abs(cross) < 1e-6) return;
    const outerA = cross > 0 ? aR : aL;
    const outerB = cross > 0 ? bR : bL;
    const dx = outerB[0] - outerA[0], dy = outerB[1] - outerA[1];
    const t = (dx * b.ty - dy * b.tx) / cross;
    const m: Vec = [outerA[0] + a.tx * t, outerA[1] + a.ty * t];
    if (Math.hypot(m[0] - p[0], m[1] - p[1]) > Math.max(a.w, b.w) * 1.05) return;
    out.push([p, outerA, m, outerB]);
  }
}

function orientPositive(poly: Vec[]): Vec[] {
  return polygonArea(poly) < 0 ? poly.slice().reverse() : poly;
}
