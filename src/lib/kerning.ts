import type { CompiledGlyph, FontDoc } from "../types/font";
import { compileGlyph } from "./compile";
import { TEMPLATES } from "./template";

/** Horizontal slices a letter's edges are measured in, from below the descender to above the ascender. */
const BANDS = 96;
/** Kerning moves in steps of this many units; smaller values are left out. */
const STEP = 5;

/** The letter whose shape decides how a character kerns: accented letters kern like their base letter. */
export function kernClass(doc: FontDoc, char: string): string {
  let c = char;
  for (let i = 0; i < 3; i++) {
    const g = doc.glyphs[c];
    const ref = g && g.mode !== "custom" ? TEMPLATES[c]?.ref : undefined;
    if (!ref) break;
    c = ref;
  }
  return c;
}

/** Stored key of a manual adjustment between two kerning classes. */
export const pairKey = (left: string, right: string) => left + right;

interface Profile {
  key: string;
  /** distance from the left edge of the advance box to the ink, per band; NaN where there's no ink */
  left: Float64Array;
  /** distance from the ink to the right edge of the advance box, per band */
  right: Float64Array;
  /** where the ink really is, side adjustments included: what the collision guard measures */
  actualLeft: Float64Array;
  actualRight: Float64Array;
  /** the same, limited to the depth white is measured to (no ink counts as the full depth) */
  leftWhite: Float64Array;
  rightWhite: Float64Array;
  /** 1 where the band holds the letter's body: ink, or the gap inside it (an i below its dot) */
  body: Uint8Array;
  bottom: number;
  top: number;
}

const profiles = new WeakMap<CompiledGlyph, Profile>();

function bands(doc: FontDoc) {
  const lo = doc.metrics.descender - 40;
  // BANDS slices up to just above the ascender or cap height; more of the same size continue up
  // to cover accents on capitals, which may not collide either
  const hi = Math.max(doc.metrics.ascender, doc.metrics.capHeight) + 120;
  const step = (hi - lo) / BANDS;
  const count = BANDS + Math.max(0, Math.ceil((doc.metrics.capHeight + 380 - hi) / step));
  return { lo, step, count, depth: doc.metrics.xHeight * 0.35, key: `${lo}:${hi}:${count}:${doc.metrics.xHeight}:${doc.params.slant}` };
}

function profileOf(doc: FontDoc, g: CompiledGlyph): Profile | null {
  if (!g.bounds || !g.contours.length) return null;
  const { lo, step, count, depth, key } = bands(doc);
  const cached = profiles.get(g);
  if (cached?.key === key) return cached;
  const min = new Float64Array(count).fill(Infinity);
  const max = new Float64Array(count).fill(-Infinity);
  // Each band is a slab: every edge is clipped to it, so corners between two bands still count.
  for (const contour of g.contours) {
    for (let i = 0, j = contour.length - 1; i < contour.length; j = i++) {
      const [ax, ay] = contour[j], [bx, by] = contour[i];
      const y0 = Math.min(ay, by), y1 = Math.max(ay, by);
      const first = Math.max(0, Math.floor((y0 - lo) / step));
      const last = Math.min(count - 1, Math.floor((y1 - lo) / step));
      for (let k = first; k <= last; k++) {
        const s0 = Math.max(y0, lo + k * step), s1 = Math.min(y1, lo + (k + 1) * step);
        const at = (y: number) => (by === ay ? Math.min(ax, bx) : ax + ((y - ay) * (bx - ax)) / (by - ay)) + g.dx;
        const p = by === ay ? Math.min(ax, bx) + g.dx : at(s0), q = by === ay ? Math.max(ax, bx) + g.dx : at(s1);
        const lowX = Math.min(p, q), highX = Math.max(p, q);
        if (lowX < min[k]) min[k] = lowX;
        if (highX > max[k]) max[k] = highX;
      }
    }
  }
  // A letter's own side adjustments (dragged on the stage) stay out of the measurement, so kerning
  // never undoes them: it reads the shapes and the font-wide spacing only.
  const own = doc.glyphs[g.char];
  const slope = Math.tan((doc.params.slant * Math.PI) / 180);
  const lsb = own?.lsb ?? 0, rsb = own?.rsb ?? 0;
  const left = new Float64Array(count), right = new Float64Array(count);
  const actualLeft = new Float64Array(count), actualRight = new Float64Array(count);
  const leftWhite = new Float64Array(count), rightWhite = new Float64Array(count), body = new Uint8Array(count);
  const bottom = g.bounds.minY, top = g.bounds.maxY;
  for (let k = 0; k < count; k++) {
    const ink = Number.isFinite(min[k]);
    actualLeft[k] = ink ? min[k] : NaN;
    actualRight[k] = ink ? g.advance - max[k] : NaN;
    // white is read along the slant, like the spacing: a slanted stem has the same white top to bottom
    const lean = (lo + (k + 0.5) * step) * slope;
    left[k] = ink ? actualLeft[k] - lsb - lean : NaN;
    right[k] = ink ? actualRight[k] - rsb + lean : NaN;
    leftWhite[k] = ink ? Math.min(Math.max(left[k], 0), depth) : depth;
    rightWhite[k] = ink ? Math.min(Math.max(right[k], 0), depth) : depth;
    const y = lo + (k + 0.5) * step;
    body[k] = ink || (bottom <= y && y <= Math.min(top, doc.metrics.xHeight)) ? 1 : 0;
  }
  const profile = { key, left, right, actualLeft, actualRight, leftWhite, rightWhite, body, bottom, top };
  profiles.set(g, profile);
  return profile;
}

const stemCache = new WeakMap<Float64Array, number>();
/** The usual white beside a straight stem: the median of a reference letter's side, where it has ink. */
function stemSpace(side: Float64Array, depth: number) {
  const hit = stemCache.get(side);
  if (hit !== undefined) return hit;
  const value = median(side, depth);
  stemCache.set(side, value);
  return value;
}

function median(side: Float64Array, depth: number) {
  const values = [...side].filter((v) => !Number.isNaN(v)).map((v) => Math.min(Math.max(v, 0), depth)).sort((a, b) => a - b);
  return values.length ? values[Math.floor(values.length / 2)] : 0;
}

interface Auto {
  /** how far the pair wants to move (negative: closer) at full strength */
  value: number;
  /** the closest it may come; kerning never goes below this */
  floor: number;
  /** the class edges the floor was measured against */
  edges: Edge;
  edgesRight: Edge;
}

const autoCache = new WeakMap<Profile, Map<Profile, Auto>>();

/**
 * How much a pair should move so the white between the two letters matches the white between
 * two straight stems. White is measured where both letters have ink side by side, and only so deep
 * (open shapes like T or L would otherwise pull everything in). Differences smaller than 40% of a
 * normal gap are what round letters always have and are left to spacing; only the part beyond
 * that is kerned. Kerning never brings two letters closer than half the usual gap or 30% of the pen
 * weight, whichever is larger; it never pushes letters apart that already sit closer than that.
 */
function autoKern(doc: FontDoc, left: Side, right: Side): Auto {
  const a = left.profile, b = right.profile, refRight = left.reference, refLeft = right.reference;
  let row = autoCache.get(a);
  if (!row) autoCache.set(a, (row = new Map()));
  const hit = row.get(b);
  if (hit !== undefined && hit.edges === left.edge && hit.edgesRight === right.edge) return hit;
  const { lo, step, depth } = bands(doc);
  let zoneLo = Math.max(a.bottom, b.bottom, doc.metrics.descender);
  let zoneHi = Math.min(a.top, b.top, doc.metrics.capHeight + doc.params.overshoot);
  // small marks like a period still get a zone a few bands tall
  if (zoneHi - zoneLo < step * 3) {
    const mid = (zoneLo + zoneHi) / 2;
    [zoneLo, zoneHi] = [mid - step * 1.5, mid + step * 1.5];
  }
  const first = Math.max(0, Math.ceil((zoneLo - lo) / step - 0.5));
  const last = Math.min(a.left.length - 1, Math.floor((zoneHi - lo) / step - 0.5));
  let white = 0, count = 0;
  const aw = a.rightWhite, bw = b.leftWhite, ab = a.body, bb = b.body;
  for (let k = first; k <= last; k++) {
    // the gap between an i and its dot is part of the letter, not white between letters
    if (!(ab[k] | bb[k])) continue;
    white += aw[k] + bw[k];
    count++;
  }
  let value = 0;
  const usual = stemSpace(refRight.right, depth) + stemSpace(refLeft.left, depth);
  if (count) {
    const raw = usual - white / count;
    const ignore = usual * 0.4;
    value = Math.sign(raw) * Math.max(0, Math.abs(raw) - ignore);
    value = Math.min(value, usual * 0.5);
  }
  // the floor keeps every accented letter of both classes clear too (Tö, not just To)
  const floor = value < 0 ? Math.min(0, closestAllowed(left.edge, right.edge, step, Math.max(usual * 0.5, doc.params.weight * 0.3))) : 0;
  const result = { value, floor, edges: left.edge, edgesRight: right.edge };
  row.set(b, result);
  return result;
}

/**
 * The tightest kerning that keeps every edge point of the left letter at least `gap` away from
 * every edge point of the right one, measured diagonally too (a y tucking under a T's bar).
 */
function closestAllowed(a: Edge, b: Edge, step: number, gap: number): number {
  const reach = Math.ceil(gap / step);
  let floor = -Infinity;
  const n = Math.min(a.actualRight.length, b.actualLeft.length);
  for (let i = 0; i < n; i++) {
    const right = a.actualRight[i];
    if (Number.isNaN(right)) continue;
    for (let j = Math.max(0, i - reach); j <= Math.min(n - 1, i + reach); j++) {
      const left = b.actualLeft[j];
      if (Number.isNaN(left)) continue;
      // band centres can be a little further apart than the ink between them: measure conservatively
      const dy = Math.max(0, Math.abs(i - j) - 0.5) * step;
      if (dy >= gap) continue;
      const need = Math.sqrt(gap * gap - dy * dy) - (right + left);
      if (need > floor) floor = need;
    }
  }
  return floor;
}

/** Where a kerning class's ink really is: its letter and every accented letter kerned like it. */
interface Edge {
  actualLeft: Float64Array;
  actualRight: Float64Array;
}

/** Marks a kerning group of accented letters whose marks reach above (ö) or below (ç) the base letter. */
const ABOVE = "\u0001", BELOW = "\u0002";
/** Separates the two groups in a pair key of the exported table. */
export const PAIR_SEP = "\u0000";
const baseOf = (group: string) => group.replace(/[\u0001\u0002]+$/, "");

const groupCache = new WeakMap<FontDoc, Map<string, string>>();
/**
 * The group a character kerns in: its base letter's (kernClass), split by where its marks reach, so
 * "To" can stay tight while "Tö" keeps clear of the dots. Hand adjustments still apply per base letter.
 */
export function kernGroup(doc: FontDoc, char: string): string {
  let cache = groupCache.get(doc);
  if (!cache) groupCache.set(doc, (cache = new Map()));
  const hit = cache.get(char);
  if (hit !== undefined) return hit;
  const base = kernClass(doc, char);
  let group = base;
  if (base !== char) {
    const own = compileGlyph(doc, char)?.bounds, parent = compileGlyph(doc, base)?.bounds;
    if (own && parent) group = base + (own.maxY > parent.maxY + 20 ? ABOVE : "") + (own.minY < parent.minY - 20 ? BELOW : "");
  }
  cache.set(char, group);
  return group;
}

const members = new WeakMap<FontDoc, Map<string, string[]>>();
/** The characters in a kerning group besides its base letter (é, è, ë in e's marks-above group). */
function membersOf(doc: FontDoc, group: string): string[] {
  let all = members.get(doc);
  if (!all) {
    all = new Map();
    for (const c of Object.keys(doc.glyphs)) {
      if (kernClass(doc, c) === c) continue;
      const g = kernGroup(doc, c);
      const list = all.get(g);
      if (list) list.push(c);
      else all.set(g, [c]);
    }
    members.set(doc, all);
  }
  return all.get(group) ?? [];
}

const edges = new WeakMap<Profile, Map<string, { members: string; edge: Edge }>>();
/** The outermost ink of the whole group, band by band: what kerning must keep clear of. */
function edgeOf(doc: FontDoc, group: string, base: Profile): Edge {
  const members = membersOf(doc, group);
  if (!members.length) return base;
  const id = members.join("");
  let byGroup = edges.get(base);
  if (!byGroup) edges.set(base, (byGroup = new Map()));
  const hit = byGroup.get(group);
  if (hit?.members === id) return hit.edge;
  const left = Float64Array.from(base.actualLeft), right = Float64Array.from(base.actualRight);
  for (const m of members) {
    const g = compileGlyph(doc, m);
    const p = g && profileOf(doc, g);
    if (!p) continue;
    for (let k = 0; k < left.length; k++) {
      const l = p.actualLeft[k], r = p.actualRight[k];
      if (!Number.isNaN(l)) left[k] = Number.isNaN(left[k]) ? l : Math.min(left[k], l);
      if (!Number.isNaN(r)) right[k] = Number.isNaN(right[k]) ? r : Math.min(right[k], r);
    }
  }
  const edge = { actualLeft: left, actualRight: right };
  byGroup.set(group, { members: id, edge });
  return edge;
}

function reference(doc: FontDoc, char: string): Profile | null {
  const upper = /[\p{Lu}\p{Nd}]/u.test(char);
  for (const ref of upper ? ["H", "n", "I", "l", "N"] : ["n", "H", "l", "I", "m"]) {
    const g = compileGlyph(doc, ref);
    const p = g && profileOf(doc, g);
    if (p) return p;
  }
  return null;
}

interface Side {
  profile: Profile;
  reference: Profile;
  /** the class's outermost ink, accents included */
  edge: Edge;
}

function sideOf(doc: FontDoc, group: string): Side | null {
  const base = baseOf(group);
  const g = compileGlyph(doc, base);
  const profile = g && profileOf(doc, g);
  const ref = reference(doc, base);
  return profile && ref ? { profile, reference: ref, edge: edgeOf(doc, group, profile) } : null;
}

function inSteps(doc: FontDoc, a: Side, b: Side) {
  const { value, floor } = autoKern(doc, a, b);
  const wanted = Math.max(value * doc.params.kerning, floor);
  // rounded toward zero, so a whole step never crosses the floor
  const steps = Math.sign(wanted) * Math.floor(Math.abs(wanted) / STEP) * STEP;
  // under 15 units is below what anyone sees, and only grows the table
  return Math.abs(steps) < 3 * STEP ? 0 : steps;
}

/** The automatic part of a pair's kerning, in whole steps. */
function automatic(doc: FontDoc, leftGroup: string, rightGroup: string): number {
  if (!doc.params.kerning) return 0;
  const a = sideOf(doc, leftGroup), b = sideOf(doc, rightGroup);
  return a && b ? inSteps(doc, a, b) : 0;
}

/** Kerning between two characters: the automatic value plus any adjustment made by hand. */
export function pairKern(doc: FontDoc, left: string, right: string): number {
  if (left === " " || right === " ") return 0;
  const l = kernGroup(doc, left), r = kernGroup(doc, right);
  return automatic(doc, l, r) + (doc.kerning?.[pairKey(baseOf(l), baseOf(r))] ?? 0);
}

/** Every nonzero pair between the font's kerning classes, for the exported font. */
export function kerningTable(doc: FontDoc, chars: string[]): { classOf: Map<string, string>; pairs: Map<string, number> } {
  const classOf = new Map<string, string>();
  for (const ch of chars) if (ch !== " ") classOf.set(ch, kernGroup(doc, ch));
  const sides = new Map<string, Side>();
  for (const c of new Set(classOf.values())) {
    const side = sideOf(doc, c);
    if (side) sides.set(c, side);
  }
  const pairs = new Map<string, number>();
  for (const [l, a] of sides) {
    for (const [r, b] of sides) {
      const value = (doc.params.kerning ? inSteps(doc, a, b) : 0) + (doc.kerning?.[pairKey(baseOf(l), baseOf(r))] ?? 0);
      if (value) pairs.set(l + PAIR_SEP + r, value);
    }
  }
  // adjustments by hand count even for classes without a shape of their own yet
  return { classOf, pairs };
}
