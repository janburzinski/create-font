import { track } from "../app/analytics";
import { Font, Glyph, Path } from "opentype.js";
import type { FontDoc, Vec } from "../../types/font";
import { CHARSET } from "../../constants/charset";
import { compileGlyph } from "../glyphs/compile";
import { fitContour, inWholeUnits } from "../glyphs/curve-fit";
import { makeKernGpos } from "./gpos";
import { ascii, fontNames, nameRecords } from "../font/font-info";
import { makeName, patchCff, patchHead, patchHhea, patchOS2, patchPost, replaceTables, verticalMetrics } from "./font-tables";
import { kerningTable } from "../glyphs/kerning";
import type { FittedContour } from "../../types/glyphs";
import type { Measured } from "../../types/export";
import { PAIR_SEP } from "../../constants/glyphs";
import { WEIGHT_NAMES } from "../../constants/font-info";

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

/** A finished table of the built font, by tag. */
function tableOf(file: ArrayBuffer, tag: string): Uint8Array {
  const view = new DataView(file);
  const bytes = new Uint8Array(file);
  for (let i = 0; i < view.getUint16(4); i++) {
    const at = 12 + i * 16;
    if (String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]) === tag) {
      const offset = view.getUint32(at + 8);
      return bytes.slice(offset, offset + view.getUint32(at + 12));
    }
  }
  throw new Error(`The built font has no ${tag} table`);
}

const has = (doc: FontDoc, chars: string) => Array.from(chars).every((c) => compileGlyph(doc, c)?.contours.length);

/** Windows code pages the font covers: Latin 1 and Mac Roman always, more with their letters. */
function codePages(doc: FontDoc): [number, number] {
  let first = 1 | (1 << 29);
  if (has(doc, "ŁłŚśŹźŻżĆćŃńĘęĄąČčŘřŠšŽžŇňĎďŤťŮůŐőŰű")) first |= 1 << 1;
  if (has(doc, "ĞğİıŞş")) first |= 1 << 4;
  if (has(doc, "ĀāĒēĖėĢģĪīĮįĶķĻļŅņŪūŲų")) first |= 1 << 7;
  return [first, 0];
}

/** Hinting zones: baseline, x-height, cap height and ascender with their overshoot, merged where they touch. */
function blueZones(doc: FontDoc) {
  const m = doc.metrics, os = Math.max(1, Math.round(doc.params.overshoot || 10));
  const zones = [[-os, 0], [m.xHeight, m.xHeight + os], [m.capHeight, m.capHeight + os], [m.ascender, m.ascender + os]].sort((a, b) => a[0] - b[0]);
  const merged: number[][] = [];
  for (const z of zones) {
    const last = merged[merged.length - 1];
    if (last && z[0] <= last[1] + 2) last[1] = Math.max(last[1], z[1]);
    else merged.push([...z]);
  }
  return { blues: merged.flat(), otherBlues: [m.descender - os, m.descender] };
}

export function buildFont(doc: FontDoc, familyOverride?: string): ArrayBuffer {
  const m = doc.metrics;
  const names = fontNames(doc, familyOverride);
  // CFF names are ASCII; a family with no Latin letters at all goes by its PostScript name there
  const asciiFamily = ascii(names.family).trim() || names.postScript.split("-")[0];
  // the fallback box, drawn the PostScript way round: outer counter-clockwise, inner clockwise
  const notdefPath = new Path();
  const w = 500, top = m.capHeight, inset = 60;
  notdefPath.moveTo(40, 0);
  notdefPath.lineTo(w - 40, 0);
  notdefPath.lineTo(w - 40, top);
  notdefPath.lineTo(40, top);
  notdefPath.close();
  notdefPath.moveTo(40 + inset, inset);
  notdefPath.lineTo(40 + inset, top - inset);
  notdefPath.lineTo(w - 40 - inset, top - inset);
  notdefPath.lineTo(w - 40 - inset, inset);
  notdefPath.close();
  const glyphs: Glyph[] = [new Glyph({ name: ".notdef", advanceWidth: w, leftSideBearing: 40, path: notdefPath })];
  const space = compileGlyph(doc, " ")!;
  glyphs.push(new Glyph({ name: "space", unicode: 32, advanceWidth: space.advance, path: new Path() }));
  // NBSP shares the space
  glyphs.push(new Glyph({ name: "uni00A0", unicode: 160, advanceWidth: space.advance, path: new Path() }));

  const measured: Measured = { xMin: 0, yMin: 0, xMax: 0, yMax: 0, advanceMax: w, minLsb: 40, minRsb: 40, maxExtent: w - 40 };
  const measure = (path: Path, advance: number) => {
    const b = path.getBoundingBox();
    if (!Number.isFinite(b.x1) || !Number.isFinite(b.x2)) return;
    measured.xMin = Math.min(measured.xMin, Math.floor(b.x1));
    measured.yMin = Math.min(measured.yMin, Math.floor(b.y1));
    measured.xMax = Math.max(measured.xMax, Math.ceil(b.x2));
    measured.yMax = Math.max(measured.yMax, Math.ceil(b.y2));
    measured.minLsb = Math.min(measured.minLsb, Math.floor(b.x1));
    measured.minRsb = Math.min(measured.minRsb, Math.floor(advance - b.x2));
    measured.maxExtent = Math.max(measured.maxExtent, Math.ceil(b.x2));
  };
  measure(notdefPath, w);
  measured.advanceMax = Math.max(w, space.advance);

  const chars = new Set([...CHARSET, ...Object.keys(doc.glyphs)]);
  const glyphIds = new Map<string, number>();
  const sorted = [...chars].filter((c) => c !== " ").sort((a, b) => a.codePointAt(0)! - b.codePointAt(0)!);
  for (const ch of sorted) {
    const g = compileGlyph(doc, ch);
    if (!g || !g.contours.length) continue;
    glyphIds.set(ch, glyphs.length);
    const path = outlinePath(g.contours, g.dx);
    measure(path, g.advance);
    measured.advanceMax = Math.max(measured.advanceMax, g.advance);
    // hmtx's left side bearing is where the ink starts (opentype.js would write 0)
    const leftSideBearing = g.bounds ? Math.round(g.bounds.minX + g.dx) : 0;
    glyphs.push(new Glyph({ name: glyphName(ch), unicode: ch.codePointAt(0)!, advanceWidth: g.advance, leftSideBearing, path }));
  }
  const font = new Font({
    familyName: ascii(names.legacyFamily).trim() || asciiFamily,
    styleName: names.legacyStyle,
    unitsPerEm: m.upm,
    ascender: m.ascender,
    descender: Math.min(m.descender, -1),
    version: names.version,
    italicAngle: -doc.params.slant,
    weightClass: names.weight,
    glyphs,
  });
  const file = font.toArrayBuffer();

  // kerning between groups of letters (accented letters kern like their base, split by where marks reach)
  const { classOf, pairs } = kerningTable(doc, [...glyphIds.keys()]);
  const glyphClass = new Map<number, string>();
  for (const [ch, id] of glyphIds) glyphClass.set(id, classOf.get(ch)!);
  const gpos = makeKernGpos(glyphClass, pairs, (key) => key.split(PAIR_SEP) as [string, string], (l, r) => l + PAIR_SEP + r);

  const slantTan = Math.tan((doc.params.slant * Math.PI) / 180);
  const vertical = verticalMetrics(m.upm, m.ascender, Math.min(m.descender, -1), measured);
  const underlineThickness = Math.max(20, Math.min(120, Math.round(doc.params.weight * 0.5)));
  const underlinePosition = Math.round(Math.min(m.descender, -1) * 0.45);
  const w0 = doc.params.width;
  const widthClass = w0 < 0.7 ? 3 : w0 < 0.85 ? 4 : w0 < 1.15 ? 5 : w0 < 1.35 ? 6 : w0 < 1.55 ? 7 : 8;
  const { blues, otherBlues } = blueZones(doc);
  return replaceTables(file, {
    name: makeName(nameRecords(doc, names)),
    "OS/2": patchOS2(tableOf(file, "OS/2"), {
      weight: names.weight, width: widthClass, fsType: names.fsType, italic: names.italic, bold: names.bold,
      regular: !names.italic && !names.bold, upm: m.upm, xHeight: m.xHeight, capHeight: m.capHeight, vertical,
      underlineThickness, slantTan, vendor: names.vendor, codePages: codePages(doc), maxContext: gpos ? 2 : 1,
    }),
    hhea: patchHhea(tableOf(file, "hhea"), vertical, measured, slantTan),
    head: patchHead(tableOf(file, "head"), names.revision, measured, names.bold, names.italic),
    post: patchPost(tableOf(file, "post"), -doc.params.slant, underlinePosition, underlineThickness),
    "CFF ": patchCff(tableOf(file, "CFF "), {
      postScript: names.postScript, fullName: `${asciiFamily} ${ascii(names.style)}`, family: asciiFamily, weightName: WEIGHT_NAMES[names.weight],
      notice: doc.info?.copyright ? ascii(doc.info.copyright) : undefined,
      bbox: [measured.xMin, measured.yMin, measured.xMax, measured.yMax], italicAngle: -doc.params.slant,
      underlinePosition, underlineThickness, blues, otherBlues,
      stdVW: Math.max(1, doc.params.weight), stdHW: Math.max(1, doc.params.weight * (1 - 0.8 * doc.params.contrast)),
    }),
    ltag: null,
    ...(gpos ? { GPOS: gpos } : {}),
  });
}

/** The exported file's name: the PostScript name, e.g. GuestSans-Regular.otf */
export const fileName = (doc: FontDoc) => `${fontNames(doc).postScript}.otf`;

export function downloadFont(doc: FontDoc) {
  const buffer = buildFont(doc);
  track("font_exported", { glyphs: Object.keys(doc.glyphs).length, kb: Math.round(buffer.byteLength / 1024) });
  const blob = new Blob([buffer], { type: "font/otf" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = fileName(doc);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
