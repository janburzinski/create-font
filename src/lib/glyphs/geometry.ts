import type { Bounds, GlyphPath, Params, PathNode, Vec } from "../../types/font";
import type { Sample } from "../../types/glyphs";

function isCurve(a: PathNode, b: PathNode) {
  return !!(a.ho && (a.ho[0] || a.ho[1])) || !!(b.hi && (b.hi[0] || b.hi[1]));
}

function segmentControls(a: PathNode, b: PathNode): [Vec, Vec, Vec, Vec] {
  return [
    [a.x, a.y],
    [a.x + (a.ho?.[0] ?? 0), a.y + (a.ho?.[1] ?? 0)],
    [b.x + (b.hi?.[0] ?? 0), b.y + (b.hi?.[1] ?? 0)],
    [b.x, b.y],
  ];
}

export function cubicAt(p: [Vec, Vec, Vec, Vec], t: number): Vec {
  const mt = 1 - t;
  const a = mt * mt * mt, b = 3 * mt * mt * t, c = 3 * mt * t * t, d = t * t * t;
  return [a * p[0][0] + b * p[1][0] + c * p[2][0] + d * p[3][0], a * p[0][1] + b * p[1][1] + c * p[2][1] + d * p[3][1]];
}

export function cubicDeriv(p: [Vec, Vec, Vec, Vec], t: number): Vec {
  const mt = 1 - t;
  const a = 3 * mt * mt, b = 6 * mt * t, c = 3 * t * t;
  return [
    a * (p[1][0] - p[0][0]) + b * (p[2][0] - p[1][0]) + c * (p[3][0] - p[2][0]),
    a * (p[1][1] - p[0][1]) + b * (p[2][1] - p[1][1]) + c * (p[3][1] - p[2][1]),
  ];
}

function norm(x: number, y: number): Vec {
  const l = Math.hypot(x, y);
  return l > 1e-9 ? [x / l, y / l] : [0, 0];
}

/** Flattens one segment into samples, including both ends. */
export function flattenSegment(a: PathNode, b: PathNode, ma: number, mb: number): Sample[] {
  const chord = norm(b.x - a.x, b.y - a.y);
  if (!isCurve(a, b)) {
    return [
      { x: a.x, y: a.y, tx: chord[0], ty: chord[1], m: ma },
      { x: b.x, y: b.y, tx: chord[0], ty: chord[1], m: mb },
    ];
  }
  const c = segmentControls(a, b);
  const net =
    Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) +
    Math.hypot(c[2][0] - c[1][0], c[2][1] - c[1][1]) +
    Math.hypot(c[3][0] - c[2][0], c[3][1] - c[2][1]);
  const n = Math.max(6, Math.min(72, Math.ceil(net / 10)));
  const out: Sample[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const [x, y] = cubicAt(c, t);
    let [dx, dy] = cubicDeriv(c, t);
    if (Math.hypot(dx, dy) < 1e-6) {
      // handle sits on its node: look a little further along
      [dx, dy] = cubicDeriv(c, t < 0.5 ? t + 0.01 : t - 0.01);
      if (Math.hypot(dx, dy) < 1e-6) [dx, dy] = chord;
    }
    const tn = norm(dx, dy);
    out.push({ x, y, tx: tn[0], ty: tn[1], m: ma + (mb - ma) * t });
  }
  return out;
}

/** Flattens a whole path into a polyline (for fills and hit tests). */
export function flattenPath(path: GlyphPath): Vec[] {
  const nodes = path.nodes;
  const out: Vec[] = [];
  const count = path.closed ? nodes.length : nodes.length - 1;
  if (nodes.length === 1) return [[nodes[0].x, nodes[0].y]];
  for (let i = 0; i < count; i++) {
    const s = flattenSegment(nodes[i], nodes[(i + 1) % nodes.length], 1, 1);
    for (let j = i === 0 ? 0 : 1; j < s.length; j++) out.push([s[j].x, s[j].y]);
  }
  if (path.closed && out.length > 1) {
    const f = out[0], l = out[out.length - 1];
    if (Math.hypot(f[0] - l[0], f[1] - l[1]) < 1e-6) out.pop();
  }
  return out;
}

export function polygonArea(poly: Vec[]): number {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    a += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]);
  }
  return -a / 2;
}

export function boundsOf(polys: Vec[][]): Bounds | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const poly of polys)
    for (const [x, y] of poly) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  return minX === Infinity ? null : { minX, minY, maxX, maxY };
}

export function nodeBounds(paths: GlyphPath[]): Bounds | null {
  return boundsOf(paths.map((p) => p.nodes.map((n) => [n.x, n.y] as Vec)));
}

function hash01(seed: number) {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** The fixed jitter Wobble gives node ni of path pi in this letter. */
function wobbleAt(params: Params, char: string, pi: number, ni: number): Vec {
  if (params.wobble <= 0) return [0, 0];
  const seed = (char.codePointAt(0) ?? 0) * 131 + pi * 17 + ni * 7;
  return [(hash01(seed) - 0.5) * 2 * params.wobble, (hash01(seed + 0.5) - 0.5) * 2 * params.wobble];
}

/** Width, wobble and slant: the affine-ish part of the parameters, applied to the skeleton. */
export function transformSkeleton(paths: GlyphPath[], params: Params, char: string): GlyphPath[] {
  const sx = params.width;
  const k = Math.tan((params.slant * Math.PI) / 180);
  return paths.map((path, pi) => ({
    ...path,
    nodes: path.nodes.map((n, ni) => {
      const [wx, wy] = wobbleAt(params, char, pi, ni);
      const x = n.x * sx + wx;
      const y = n.y + wy;
      const out: PathNode = { ...n, x: x + y * k, y };
      if (n.hi) out.hi = [n.hi[0] * sx + n.hi[1] * k, n.hi[1]];
      if (n.ho) out.ho = [n.ho[0] * sx + n.ho[1] * k, n.ho[1]];
      return out;
    }),
  }));
}

/** Maps a delta in display space back to skeleton space (ignores wobble). */
export function inverseDelta(params: Params, dx: number, dy: number): Vec {
  const k = Math.tan((params.slant * Math.PI) / 180);
  return [(dx - dy * k) / params.width, dy];
}

export function inversePoint(params: Params, x: number, y: number): Vec {
  return inverseDelta(params, x, y);
}

/** Where node ni of path pi has to be stored so it's drawn at (x, y), its wobble included. */
export function inverseNode(params: Params, char: string, pi: number, ni: number, x: number, y: number): Vec {
  const [wx, wy] = wobbleAt(params, char, pi, ni);
  return [inversePoint(params, x - wx, y)[0], y - wy];
}

export function forwardPoint(params: Params, x: number, y: number): Vec {
  const k = Math.tan((params.slant * Math.PI) / 180);
  return [x * params.width + y * k, y];
}

export function segIntersect(a: Vec, b: Vec, c: Vec, d: Vec): boolean {
  const d1 = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const d2 = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
  const d3 = (d[0] - c[0]) * (a[1] - c[1]) - (d[1] - c[1]) * (a[0] - c[0]);
  const d4 = (d[0] - c[0]) * (b[1] - c[1]) - (d[1] - c[1]) * (b[0] - c[0]);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

function distToSegment(p: Vec, a: Vec, b: Vec): number {
  const vx = b[0] - a[0], vy = b[1] - a[1];
  const l2 = vx * vx + vy * vy;
  let t = l2 ? ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * vx), p[1] - (a[1] + t * vy));
}

export function distToPolyline(p: Vec, line: Vec[], closed = false): number {
  if (line.length === 1) return Math.hypot(p[0] - line[0][0], p[1] - line[0][1]);
  let best = Infinity;
  const n = closed ? line.length : line.length - 1;
  for (let i = 0; i < n; i++) best = Math.min(best, distToSegment(p, line[i], line[(i + 1) % line.length]));
  return best;
}

export function pointInPolygons(p: Vec, polys: Vec[][]): boolean {
  let wind = 0;
  for (const poly of polys) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[j], b = poly[i];
      if (a[1] <= p[1]) {
        if (b[1] > p[1] && (b[0] - a[0]) * (p[1] - a[1]) - (p[0] - a[0]) * (b[1] - a[1]) > 0) wind++;
      } else if (b[1] <= p[1] && (b[0] - a[0]) * (p[1] - a[1]) - (p[0] - a[0]) * (b[1] - a[1]) < 0) wind--;
    }
  }
  return wind !== 0;
}

export const roundTenth = (value: number) => Math.round(value * 10) / 10;
