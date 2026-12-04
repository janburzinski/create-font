import { track } from "./analytics";
import { Font, Glyph, Path } from "opentype.js";
import type { FontDoc, Vec } from "../types/font";
import { CHARSET } from "../constants/charset";
import { compileGlyph } from "./compile";
import { fitContour, inWholeUnits, type FittedContour } from "./curve-fit";
import { makeKernGpos, withTable } from "./gpos";
import { kerningTable } from "./kerning";

// Compiled outlines are reused while a glyph is unchanged, so its curves are fitted once.
const fits = new WeakMap<Vec[], FittedContour | null>();
function fitted(contour: Vec[]) {
  let fit = fits.get(contour);
  if (fit === undefined) fits.set(contour, (fit = fitContour(contour)));
  return fit;
}

/** A glyph's outline as smooth curves in whole font units. */
function outlinePath(contours: Vec[][], dx: number): Path {
  const path = new Path();
  for (const contour of contours) {
    const fit = fitted(contour);
    const placed = fit && inWholeUnits(fit, dx);
    if (!placed) continue;
    path.moveTo(...placed.start);
    for (const s of placed.segments) {
      if (s.kind === "line") path.lineTo(...s.to);
      else path.curveTo(...s.c1, ...s.c2, ...s.to);
    }
    path.close();
  }
  return path;
}

function glyphName(ch: string) {
  const cp = ch.codePointAt(0)!;
  if (/^[A-Za-z]$/.test(ch)) return ch;
  return "uni" + cp.toString(16).toUpperCase().padStart(4, "0");
}

export function familyName(doc: FontDoc) {
  return doc.name.replace(/[^\p{L}\p{N} \-]/gu, "").trim().slice(0, 60) || "Untitled";
}

export function buildFont(doc: FontDoc, family = familyName(doc)): ArrayBuffer {
  const m = doc.metrics;
  const notdefPath = new Path();
  const w = 500, top = m.capHeight, inset = 60;
  notdefPath.moveTo(40, 0);
  notdefPath.lineTo(40, top);
  notdefPath.lineTo(w - 40, top);
  notdefPath.lineTo(w - 40, 0);
  notdefPath.close();
  notdefPath.moveTo(40 + inset, inset);
  notdefPath.lineTo(w - 40 - inset, inset);
  notdefPath.lineTo(w - 40 - inset, top - inset);
  notdefPath.lineTo(40 + inset, top - inset);
  notdefPath.close();
  const glyphs: Glyph[] = [new Glyph({ name: ".notdef", advanceWidth: w, path: notdefPath })];
  const space = compileGlyph(doc, " ")!;
  glyphs.push(new Glyph({ name: "space", unicode: 32, advanceWidth: space.advance, path: new Path() }));
  // NBSP shares the space
  glyphs.push(new Glyph({ name: "uni00A0", unicode: 160, advanceWidth: space.advance, path: new Path() }));

  const chars = new Set([...CHARSET, ...Object.keys(doc.glyphs)]);
  const glyphIds = new Map<string, number>();
  const sorted = [...chars].filter((c) => c !== " ").sort((a, b) => a.codePointAt(0)! - b.codePointAt(0)!);
  for (const ch of sorted) {
    const g = compileGlyph(doc, ch);
    if (!g || !g.contours.length) continue;
    glyphIds.set(ch, glyphs.length);
    // hmtx's left side bearing is where the ink starts (opentype.js would write 0)
    const leftSideBearing = g.bounds ? Math.round(g.bounds.minX + g.dx) : 0;
    glyphs.push(new Glyph({ name: glyphName(ch), unicode: ch.codePointAt(0)!, advanceWidth: g.advance, leftSideBearing, path: outlinePath(g.contours, g.dx) }));
  }
  const font = new Font({
    familyName: family,
    styleName: doc.params.slant > 0.5 ? "Italic" : "Regular",
    unitsPerEm: m.upm,
    ascender: Math.max(m.ascender, m.capHeight + 120),
    descender: Math.min(m.descender, -1),
    designer: "Made with create",
    version: "1.0",
    italicAngle: -doc.params.slant,
    weightClass: Math.round(Math.max(100, Math.min(900, 100 + (doc.params.weight - 10) * 4.2)) / 100) * 100,
    glyphs,
  });
  const file = font.toArrayBuffer();
  // kerning between classes of letters (accented letters share their base letter's class)
  const { classOf, pairs } = kerningTable(doc, [...glyphIds.keys()]);
  const glyphClass = new Map<number, string>();
  for (const [ch, id] of glyphIds) glyphClass.set(id, classOf.get(ch)!);
  const gpos = makeKernGpos(glyphClass, pairs, (key) => Array.from(key) as [string, string]);
  return gpos ? withTable(file, "GPOS", gpos) : file;
}

export function downloadFont(doc: FontDoc) {
  const buffer = buildFont(doc);
  track("font_exported", { glyphs: Object.keys(doc.glyphs).length, kb: Math.round(buffer.byteLength / 1024) });
  const blob = new Blob([buffer], { type: "font/otf" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${familyName(doc).replace(/\s+/g, "-")}.otf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
