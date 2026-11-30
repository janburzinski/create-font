import type { Bounds, FontDoc, Glyph, GlyphPath } from "../types/font";
import { flattenPath } from "./geometry";
import { mapPaths } from "./transform";

type Target = { bottom: number; top: number } | { top: number; scaleLike: string } | { scaleOnly: true };

const X_LETTERS = "acemnorsuvwxzi";
const ASC = "bdfhklß";
const DESC = "gpqyj";
const UPPER_ASC = "ABCDEFGHIKLMNOPRSTUVWXYZ";

/** Where each letter should reach, in font units. */
function targetFor(ch: string, doc: FontDoc): Target {
  const m = doc.metrics;
  if (X_LETTERS.includes(ch)) return { bottom: 0, top: m.xHeight };
  if (ASC.includes(ch)) return { bottom: 0, top: m.ascender };
  if (ch === "t") return { bottom: 0, top: m.xHeight + (m.ascender - m.xHeight) * 0.6 };
  if (DESC.includes(ch)) return { bottom: m.descender, top: m.xHeight };
  if (UPPER_ASC.includes(ch) || /[0-9]/.test(ch)) return { bottom: 0, top: m.capHeight };
  if (ch === "Q" || ch === "J") return { top: m.capHeight, scaleLike: "O" };
  return { scaleOnly: true };
}

/** The letter's main body: small marks like the dots on i and j don't count. */
function bodyBounds(paths: GlyphPath[]): Bounds | null {
  const boxes = paths.map((p) => {
    const pts = flattenPath(p);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of pts) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    return { minX, minY, maxX, maxY, size: Math.hypot(maxX - minX, maxY - minY) };
  }).filter((b) => b.minX !== Infinity);
  if (!boxes.length) return null;
  const biggest = Math.max(...boxes.map((b) => b.size));
  const body = boxes.filter((b) => b.size >= biggest * 0.3);
  return {
    minX: Math.min(...body.map((b) => b.minX)),
    minY: Math.min(...body.map((b) => b.minY)),
    maxX: Math.max(...body.map((b) => b.maxX)),
    maxY: Math.max(...body.map((b) => b.maxY)),
  };
}

/** Uniformly scales and moves a glyph's skeleton so its body spans [bottom, top] in ink. */
function scaleGlyph(g: Glyph, doc: FontDoc, factor: number, anchorY: number, targetY: number, b: Bounds): Glyph {
  const plain = { ...doc.params, width: 1, slant: 0 };
  const map = ([x, y]: [number, number]): [number, number] => [b.minX + (x - b.minX) * factor, targetY + (y - anchorY) * factor];
  return { ...g, paths: mapPaths(g.paths, () => true, map, plain) };
}

export interface FitResult {
  doc: FontDoc;
  fitted: string[];
}

/**
 * Sizes hand-made letters to the guide lines: x-height letters reach the
 * x-height, ascenders the ascender, capitals the cap height, and so on.
 * Letters keep their own shape; they are scaled evenly and moved.
 */
export function fitToGuides(doc: FontDoc, chars: string[]): FitResult {
  const pen = doc.params.weight / 2;
  const glyphs = { ...doc.glyphs };
  const fitted: string[] = [];
  const factors: Record<string, number> = {};
  const lowerFactors: number[] = [];

  const run = (ch: string) => {
    const g = glyphs[ch];
    if (!g || g.mode !== "custom" || !g.paths.length) return;
    const b = bodyBounds(g.paths);
    if (!b) return;
    const height = b.maxY - b.minY;
    if (height < 4) return;
    const t = targetFor(ch, doc);
    if ("bottom" in t) {
      const span = t.top - t.bottom - 2 * pen;
      if (span <= 10) return;
      const f = span / height;
      factors[ch] = f;
      if (ch === ch.toLowerCase()) lowerFactors.push(f);
      glyphs[ch] = scaleGlyph(g, doc, f, b.minY, t.bottom + pen, b);
      fitted.push(ch);
    } else if ("scaleLike" in t) {
      const f = factors[t.scaleLike] ?? (doc.metrics.capHeight - 2 * pen) / height;
      glyphs[ch] = scaleGlyph(g, doc, f, b.maxY, t.top - pen, b);
      fitted.push(ch);
    }
  };
  // letters others borrow their scale from go first
  const order = [...chars].sort((a, b) => (a === "O" ? -1 : b === "O" ? 1 : 0));
  for (const ch of order) run(ch);

  // punctuation and the rest follow the average lowercase scale, around the baseline
  const avg = lowerFactors.length ? lowerFactors.reduce((s, f) => s + f, 0) / lowerFactors.length : null;
  if (avg) {
    for (const ch of chars) {
      const g = glyphs[ch];
      if (fitted.includes(ch) || !g || g.mode !== "custom" || !g.paths.length) continue;
      if (!("scaleOnly" in targetFor(ch, doc))) continue;
      const b = bodyBounds(g.paths);
      if (!b) continue;
      glyphs[ch] = scaleGlyph(g, doc, avg, 0, 0, b);
      fitted.push(ch);
    }
  }
  return { doc: { ...doc, glyphs }, fitted };
}

export function handwrittenChars(doc: FontDoc): string[] {
  return Object.keys(doc.glyphs).filter((c) => doc.glyphs[c].mode === "custom" && doc.glyphs[c].paths.length > 0);
}
