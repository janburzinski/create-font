/**
 * Kerning, for every preset: the exported GPOS says what the editor shows (accented letters
 * included), straight pairs stay untouched, no kerned pair collides, and a letter's own side
 * adjustments never change its kerning.
 * Usage: bun scripts/checks/kern-check.ts
 */
import assert from "node:assert/strict";
import { parse } from "opentype.js";
import { newDoc } from "../../src/lib/font/doc";
import { buildFont } from "../../src/lib/export/otf";
import { compileGlyph } from "../../src/lib/glyphs/compile";
import { pairKern } from "../../src/lib/glyphs/kerning";
import { PRESETS } from "../../src/constants/defaults";
import type { CompiledGlyph } from "../../src/types/font";
import { gposOf, readKern } from "../../src/lib/export/gpos";

const SAMPLE = ["AV", "VA", "To", "Ty", "Yo", "LT", "P.", "r.", "Wa", "Äv", "Tö", "ÀV", "ŁT", "ÿ.", "«A", "“A", "ov", "Fo", "nn", "oo", "HH"];
const STRAIGHT = ["nn", "HH", "ll", "ii", "nl", "Hl", "IH", "mn"];
const COLLIDE = [..."AVTYWLPFKXroyevwkxfaceos.,;:-'\"’“”«»()"];

const toSegment = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};
function closest(a: CompiledGlyph, ax: number, b: CompiledGlyph, bx: number): number {
  return Math.min(oneWay(a, ax, b, bx), oneWay(b, bx, a, ax));
}
function oneWay(a: CompiledGlyph, ax: number, b: CompiledGlyph, bx: number) {
  let best = Infinity;
  for (const ca of a.contours) for (const [x, y] of ca) {
    for (const cb of b.contours) for (let i = 0; i < cb.length; i++) {
      const [x0, y0] = cb[i], [x1, y1] = cb[(i + 1) % cb.length];
      best = Math.min(best, toSegment(x + ax, y, x0 + bx, y0, x1 + bx, y1));
    }
  }
  return best;
}

for (const preset of PRESETS) {
  const doc = newDoc("Kern " + preset.name, "template");
  Object.assign(doc.params, preset.params);
  const file = buildFont(doc);
  const font = parse(file);
  const gpos = gposOf(file);
  for (const pair of SAMPLE) {
    const [l, r] = Array.from(pair);
    // read back from the table itself: opentype.js skips the extension lookups big tables use
    const exported = gpos ? readKern(gpos, font.charToGlyph(l).index, font.charToGlyph(r).index) : 0;
    assert.equal(exported, pairKern(doc, l, r), `${preset.name}: exported kerning of ${pair}`);
  }
  for (const pair of STRAIGHT) {
    const [l, r] = Array.from(pair);
    assert.equal(pairKern(doc, l, r), 0, `${preset.name}: ${pair} is a straight pair and stays unkerned`);
  }
  const gap = Math.max(doc.params.weight * 0.3, doc.params.spacing);
  let tightest = { d: Infinity, pair: "" };
  for (const l of COLLIDE) for (const r of COLLIDE) {
    const k = pairKern(doc, l, r);
    if (!k) continue;
    const a = compileGlyph(doc, l)!, b = compileGlyph(doc, r)!;
    const d = closest(a, a.dx, b, a.advance + k + b.dx);
    if (d < tightest.d) tightest = { d, pair: l + r };
  }
  assert.ok(tightest.d >= gap * 0.9, `${preset.name}: ${tightest.pair} comes ${tightest.d.toFixed(1)} units close (keep ${gap.toFixed(0)})`);
  const moved = { ...doc, glyphs: { ...doc.glyphs, o: { ...doc.glyphs.o, lsb: -25, rsb: 15 } } };
  assert.equal(pairKern(moved, "T", "o"), pairKern(doc, "T", "o"), `${preset.name}: side adjustments leave kerning alone`);
  console.log(`${preset.name}: AV ${pairKern(doc, "A", "V")}, To ${pairKern(doc, "T", "o")}, closest kerned pair ${tightest.pair} at ${tightest.d.toFixed(0)}`);
}
console.log("kern check ok");
