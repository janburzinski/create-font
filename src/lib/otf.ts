import { Font, Glyph, Path } from "opentype.js";
import type { FontDoc } from "../types/font";
import { CHARSET } from "../constants/charset";
import { compileGlyph } from "./compile";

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
  const sorted = [...chars].filter((c) => c !== " ").sort((a, b) => a.codePointAt(0)! - b.codePointAt(0)!);
  for (const ch of sorted) {
    const g = compileGlyph(doc, ch);
    if (!g || !g.contours.length) continue;
    const path = new Path();
    for (const c of g.contours) {
      let started = false;
      let px = NaN, py = NaN;
      for (const [x, y] of c) {
        const rx = Math.round(x + g.dx), ry = Math.round(y);
        if (rx === px && ry === py) continue;
        if (!started) path.moveTo(rx, ry);
        else path.lineTo(rx, ry);
        started = true;
        px = rx;
        py = ry;
      }
      if (started) path.close();
    }
    glyphs.push(new Glyph({ name: glyphName(ch), unicode: ch.codePointAt(0)!, advanceWidth: g.advance, path }));
  }
  const font = new Font({
    familyName: family,
    styleName: doc.params.slant > 0.5 ? "Italic" : "Regular",
    unitsPerEm: m.upm,
    ascender: Math.max(m.ascender, m.capHeight + 120),
    descender: Math.min(m.descender, -1),
    designer: "Made with Inkform",
    version: "1.0",
    italicAngle: -doc.params.slant,
    weightClass: Math.round(Math.max(100, Math.min(900, 100 + (doc.params.weight - 10) * 4.2)) / 100) * 100,
    glyphs,
  });
  return font.toArrayBuffer();
}

let faceCounter = 0;
let currentFace: FontFace | null = null;

/** Loads the compiled font into the page under a fresh family name. */
export async function loadLiveFace(doc: FontDoc): Promise<string> {
  const family = `inkform-live-${++faceCounter}`;
  const buffer = buildFont(doc, family);
  const face = new FontFace(family, buffer);
  await face.load();
  document.fonts.add(face);
  const old = currentFace;
  currentFace = face;
  if (old) setTimeout(() => document.fonts.delete(old), 1500);
  return family;
}

export function downloadFont(doc: FontDoc) {
  const buffer = buildFont(doc);
  const blob = new Blob([buffer], { type: "font/otf" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${familyName(doc).replace(/\s+/g, "-")}.otf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
