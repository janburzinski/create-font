import * as ClipperNS from "clipper-lib";
import type { CompiledGlyph, FontDoc, Glyph, GlyphPath, Params, Vec } from "../types/font";
import { TEMPLATES, evalSpec, appendArc } from "./template";
import { boundsOf, flattenPath, nodeBounds, transformSkeleton } from "./geometry";
import { strokePath } from "./stroke";
import { roundCorners } from "./rounding";
import { uid } from "./id";

const ClipperLib: typeof ClipperNS = (ClipperNS as unknown as { default?: typeof ClipperNS }).default ?? ClipperNS;

const SCALE = 16;

function toClipper(polys: Vec[][]): ClipperNS.Paths {
  return polys
    .filter((p) => p.length >= 3)
    .map((p) => p.map(([x, y]) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) })));
}

/** Merges stroke polygons (nonzero) with filled contours (even-odd). */
export function unionOutline(strokes: Vec[][], fills: Vec[][]): Vec[][] {
  if (!strokes.length && !fills.length) return [];
  const c = new ClipperLib.Clipper();
  c.AddPaths(toClipper(strokes), ClipperLib.PolyType.ptSubject, true);
  c.AddPaths(toClipper(fills), ClipperLib.PolyType.ptClip, true);
  const solution: ClipperNS.Paths = [];
  c.Execute(ClipperLib.ClipType.ctUnion, solution, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftEvenOdd);
  const cleaned = ClipperLib.Clipper.CleanPolygons(solution, 0.05 * SCALE) as ClipperNS.Paths;
  return cleaned
    .filter((p) => p.length >= 3)
    .map((p) => p.map((pt) => [pt.X / SCALE, pt.Y / SCALE] as Vec))
    .filter((p) => Math.abs(area(p)) > 1);
}

function area(p: Vec[]) {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] + p[i][0]) * (p[j][1] - p[i][1]);
  return -a / 2;
}

// Keep structural reuse across copies of a document, including worker messages.
const serialized = new WeakMap<object, string>();
function structuralKey(value: object): string {
  let key = serialized.get(value);
  if (key === undefined) {
    key = JSON.stringify(value);
    serialized.set(value, key);
  }
  return key;
}

// ---- skeletons --------------------------------------------------------------

function dieresis(base: GlyphPath[], doc: FontDoc, upper: boolean): GlyphPath[] {
  const b = nodeBounds(base);
  const h = doc.params.weight / 2;
  const cx = b ? (b.minX + b.maxX) / 2 : 0;
  const metric = upper ? doc.metrics.capHeight + 90 + h : doc.metrics.xHeight + 100 + h;
  const top = b ? b.maxY + h + 80 + h : metric;
  const y = Math.max(metric, top);
  const gap = Math.max(80, h * 1.8 + 30);
  return [-1, 1].map((s) => {
    const nodes: GlyphPath["nodes"] = [];
    appendArc(nodes, cx + s * gap, y, h * 1.15, h * 1.15, 90, 450, 1);
    const last = nodes.pop()!;
    nodes[0].hi = last.hi;
    return { id: "mark" + s, kind: "fill" as const, closed: true, nodes };
  });
}

/** The skeleton of a glyph in its own (untransformed) space. */
export function resolveSkeleton(doc: FontDoc, char: string, depth = 0): GlyphPath[] | null {
  const g = doc.glyphs[char];
  if (!g) return null;
  if (g.mode === "custom") return g.paths;
  const spec = TEMPLATES[char];
  if (!spec) return g.paths;
  if (spec.ref) {
    if (depth > 2) return null;
    const base = resolveSkeleton(doc, spec.ref, depth + 1);
    // no marks floating on their own while the base letter is missing
    if (!base || !base.length) return null;
    return [...base, ...dieresis(base, doc, spec.marks === "dieresis-uc")];
  }
  return evalSpec(spec, { metrics: doc.metrics, params: doc.params });
}

/** A copy of the template as plain paths, so it can be edited by hand. */
export function materialize(doc: FontDoc, char: string): GlyphPath[] {
  const sk = resolveSkeleton(doc, char) ?? [];
  const r = (v: number) => Math.round(v * 100) / 100;
  return sk.map((p) => ({
    ...p,
    id: uid(),
    nodes: p.nodes.map((n) => ({
      ...n,
      x: r(n.x),
      y: r(n.y),
      ...(n.hi ? { hi: [r(n.hi[0]), r(n.hi[1])] as [number, number] } : {}),
      ...(n.ho ? { ho: [r(n.ho[0]), r(n.ho[1])] as [number, number] } : {}),
    })),
  }));
}

/** The existing custom paths, or a fresh editable copy of the template. */
export function editablePaths(doc: FontDoc, char: string): GlyphPath[] {
  const glyph = doc.glyphs[char];
  return glyph?.mode === "custom" ? glyph.paths : materialize(doc, char);
}

// ---- compile ----------------------------------------------------------------

const cache = new Map<string, { outline: ReturnType<typeof compileOutline>; glyph: CompiledGlyph }>();
const outlineParams = new WeakMap<Params, string>();

function outlineParamsKey(p: Params) {
  let key = outlineParams.get(p);
  if (key === undefined) {
    const { spacing: _spacing, wordSpace: _wordSpace, ...geometry } = p;
    key = JSON.stringify(geometry);
    outlineParams.set(p, key);
  }
  return key;
}

function skeletonKey(doc: FontDoc, char: string, g: Glyph, depth = 0): string {
  const spec = TEMPLATES[char];
  const round = "~" + (g.cornerRadius ?? 0);
  if (g.mode === "custom" || !spec) return "paths:" + structuralKey(g.paths) + round;
  if (!spec.ref) return "template" + round;
  const base = doc.glyphs[spec.ref];
  return "ref:" + (base && depth <= 2 ? skeletonKey(doc, spec.ref, base, depth + 1) : "-") + round;
}

/** The letter's corner radius; accented letters follow their base letter unless they have their own. */
function letterRadius(doc: FontDoc, char: string, depth = 0): number {
  const g = doc.glyphs[char];
  if (g?.cornerRadius !== undefined) return g.cornerRadius;
  const ref = g?.mode !== "custom" ? TEMPLATES[char]?.ref : undefined;
  return ref && depth <= 2 ? letterRadius(doc, ref, depth + 1) : 0;
}

function compileOutline(doc: FontDoc, char: string) {
  const sk = resolveSkeleton(doc, char) ?? [];
  // the editor shows the skeleton as drawn; the pen follows it with any rounded corners applied
  const skeleton = transformSkeleton(sk, doc.params, char);
  const rounded = roundCorners(sk, letterRadius(doc, char));
  const drawn = rounded === sk ? skeleton : transformSkeleton(rounded, doc.params, char);
  const strokes: Vec[][] = [];
  const fills: Vec[][] = [];
  for (const path of drawn) {
    if (!path.nodes.length) continue;
    if (path.kind === "fill") {
      const poly = flattenPath({ ...path, closed: true });
      if (poly.length >= 3) fills.push(poly);
    } else strokes.push(...strokePath(path, doc.params));
  }
  const contours = unionOutline(strokes, fills);
  return { contours, bounds: boundsOf(contours), skeleton };
}

export function compileGlyph(doc: FontDoc, char: string): CompiledGlyph | null {
  if (char === " ") {
    return { char, contours: [], bounds: null, skeleton: [], advance: Math.round(doc.params.wordSpace * doc.params.width), dx: 0 };
  }
  const g = doc.glyphs[char];
  if (!g) return null;
  const key = char.length + ":" + char + "|" + skeletonKey(doc, char, g) + "|" + outlineParamsKey(doc.params) + "|" + structuralKey(doc.metrics);
  const cached = cache.get(key);
  const outline = cached?.outline ?? compileOutline(doc, char);
  const { bounds } = outline;
  const sp = doc.params.spacing;
  const width = bounds ? bounds.maxX - bounds.minX + 2 * sp + g.lsb + g.rsb : 2 * sp + g.lsb + g.rsb + 200;
  const advance = Math.max(Math.round(width), 10);
  const dx = bounds ? sp + g.lsb - bounds.minX : sp + g.lsb;
  if (cached?.glyph.advance === advance && cached.glyph.dx === dx) return cached.glyph;
  const glyph: CompiledGlyph = { char, ...outline, advance, dx };
  if (cached) cached.glyph = glyph;
  else {
    if (cache.size > 3000) cache.clear();
    cache.set(key, { outline, glyph });
  }
  return glyph;
}

export function hasInk(doc: FontDoc, char: string) {
  const c = compileGlyph(doc, char);
  return !!c && c.contours.length > 0;
}

export interface LaidGlyph {
  char: string;
  x: number;
  glyph: CompiledGlyph | null;
  advance: number;
}

export const MISSING_ADVANCE = 420;

export function layoutText(doc: FontDoc, text: string): { items: LaidGlyph[]; width: number } {
  const items: LaidGlyph[] = [];
  let x = 0;
  for (const char of Array.from(text)) {
    const glyph = compileGlyph(doc, char);
    const ok = glyph && (char === " " || glyph.contours.length > 0);
    const advance = ok ? glyph!.advance : MISSING_ADVANCE;
    items.push({ char, x, glyph: ok ? glyph : null, advance });
    x += advance;
  }
  return { items, width: x };
}

const svgPaths = new WeakMap<Vec[][], { dx: number; d: string }>();

/** SVG path data with y flipped, so it can sit in a y-down viewBox. */
export function contoursToD(contours: Vec[][], dx = 0, dy = 0, precision = 1): string {
  const cacheable = dy === 0 && precision === 1;
  const cached = cacheable ? svgPaths.get(contours) : undefined;
  if (cached?.dx === dx) return cached.d;
  const f = (v: number) => (Math.round(v * precision) / precision).toString();
  let d = "";
  for (const c of contours) {
    if (!c.length) continue;
    d += "M" + f(c[0][0] + dx) + " " + f(-(c[0][1] + dy));
    for (let i = 1; i < c.length; i++) d += "L" + f(c[i][0] + dx) + " " + f(-(c[i][1] + dy));
    d += "Z";
  }
  if (cacheable) svgPaths.set(contours, { dx, d });
  return d;
}

const flipY = (x: number, y: number): Vec => [x, -y];

/** SVG path data of skeleton centre lines; map turns units into drawing coordinates. */
export function skeletonToD(paths: GlyphPath[], map: (x: number, y: number) => Vec = flipY): string {
  let d = "";
  const pt = (x: number, y: number) => {
    const [a, b] = map(x, y);
    return a.toFixed(2) + " " + b.toFixed(2);
  };
  for (const p of paths) {
    const n = p.nodes;
    if (!n.length) continue;
    d += "M" + pt(n[0].x, n[0].y);
    if (n.length === 1) d += "L" + pt(n[0].x + 0.01, n[0].y);
    const count = p.closed ? n.length : n.length - 1;
    for (let i = 0; i < count; i++) {
      const a = n[i], b = n[(i + 1) % n.length];
      if ((a.ho && (a.ho[0] || a.ho[1])) || (b.hi && (b.hi[0] || b.hi[1]))) {
        d += "C" + pt(a.x + (a.ho?.[0] ?? 0), a.y + (a.ho?.[1] ?? 0)) + " " + pt(b.x + (b.hi?.[0] ?? 0), b.y + (b.hi?.[1] ?? 0)) + " " + pt(b.x, b.y);
      } else d += "L" + pt(b.x, b.y);
    }
    if (p.closed) d += "Z";
  }
  return d;
}

/** A small SVG path for previews of a line of text. */
export function textPreview(doc: FontDoc, text: string): { d: string; width: number } {
  const { items, width } = layoutText(doc, text);
  let d = "";
  for (const { glyph, x } of items) {
    if (!glyph) continue;
    const offset = x + glyph.dx;
    for (const contour of glyph.contours) {
      let lastX = 0, lastY = 0;
      for (let i = 0; i < contour.length; i++) {
        const [px, py] = contour[i];
        const nextX = Math.round(px + offset), nextY = Math.round(-py);
        // Round the absolute coordinates first, then encode exact deltas.
        const dx = nextX - lastX, dy = nextY - lastY;
        const prefix = i === 0 ? "M" : i === 1 ? "l" : dx < 0 ? "" : " ";
        d += prefix + dx + (dy < 0 ? "" : " ") + dy;
        lastX = nextX;
        lastY = nextY;
      }
      if (contour.length) d += "Z";
    }
  }
  return { d, width };
}
