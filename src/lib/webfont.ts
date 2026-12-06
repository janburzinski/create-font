import type { FontDoc } from "../types/font";
import { CHARSET } from "../constants/charset";
import { compileGlyph } from "./compile";
import { ascii, fontNames, WEIGHT_NAMES, type FontNames } from "./font-info";
import { buildFont } from "./otf";
import { woff2 } from "./woff2";

export type FontFormat = "otf" | "woff2";

export interface FamilyOptions {
  /** weight classes, 100–900 */
  weights: number[];
  /** an italic of every weight as well */
  italic: boolean;
  /** the italics' slant in degrees; defaults to the font's own slant if it leans, else 10° */
  slant?: number;
}

export interface BuiltFont {
  /** file name without extension: the PostScript name */
  base: string;
  names: FontNames;
  otf?: Uint8Array;
  woff2?: Uint8Array;
  unicodeRange: string;
}

export const DEFAULT_ITALIC_SLANT = 10;
export const FAMILY_WEIGHTS = Object.keys(WEIGHT_NAMES).map(Number);

/**
 * Stem thickness of each weight relative to Regular, close to what real families use (a Black stem is
 * about 1.7× the Regular one, not the 2.5× a straight scale of the pen would give).
 */
export const STEM_RATIOS: Record<number, number> = { 100: 0.4, 200: 0.55, 300: 0.75, 400: 1, 500: 1.12, 600: 1.25, 700: 1.42, 800: 1.58, 900: 1.72 };
/** the smallest counter, as a share of the horizontal stroke, that letters like e, s, a and 8 keep */
const MIN_COUNTER = 0.8;
/** bars grow slower than stems in heavier weights (by the stem ratio to this power), as in real families */
const BAR_GROWTH = 0.65;
/** heavier weights get a little wider, 2.5% per step above Regular, at most 10% */
const widthFactor = (weightClass: number) => 1 + Math.min(0.1, Math.max(0, (weightClass - 400) / 100) * 0.025);

/** How thick the pen draws a vertical stem and a horizontal bar, from its width, contrast and angle. */
export function penStrokes(weight: number, contrast: number, penAngle: number) {
  const k = 1 - 0.94 * Math.max(0, Math.min(1, contrast));
  const a = (penAngle * Math.PI) / 180, c2 = Math.cos(a) ** 2, s2 = Math.sin(a) ** 2;
  return { vertical: weight * Math.sqrt(c2 + k * k * s2), horizontal: weight * Math.sqrt(s2 + k * k * c2) };
}

/**
 * The thickest horizontal bar that still leaves room for e, s, a and 8: three bars and two counters
 * share the x-height plus overshoots, and each counter keeps at least MIN_COUNTER of a bar.
 */
export const horizontalLimit = (doc: FontDoc) => (doc.metrics.xHeight + 2 * doc.params.overshoot) / (3 + 2 * MIN_COUNTER);

export interface PenPlan {
  weight: number;
  contrast: number;
  width: number;
  /** stem and bar thickness this pen draws, in font units */
  vertical: number;
  horizontal: number;
  /** false when this weight can't be drawn heavier than the next lighter one without closing counters */
  available: boolean;
}

function planFor(doc: FontDoc, weightClass: number, base: number): Omit<PenPlan, "available"> {
  const p = doc.params;
  const own = penStrokes(p.weight, p.contrast, p.penAngle);
  if (weightClass === base) return { weight: p.weight, contrast: p.contrast, width: p.width, ...own };
  const scale = STEM_RATIOS[weightClass] / STEM_RATIOS[base];
  let vertical = own.vertical * scale;
  // stems follow the ratios; bars grow slower and never past the limit that keeps counters open
  const horizontal = Math.min(own.horizontal * (scale > 1 ? scale ** BAR_GROWTH : scale), horizontalLimit(doc));
  const wanted = horizontal / vertical;
  // more contrast thins the bars more than the stems; the font's own contrast is the least it gets
  let contrast = p.contrast, best = { contrast, ratio: own.horizontal / own.vertical };
  for (let c = p.contrast; c <= 1.0001; c += 0.005) {
    const s = penStrokes(1, c, p.penAngle), r = s.horizontal / s.vertical;
    if (r < best.ratio) best = { contrast: c, ratio: r };
    if (r <= wanted + 1e-4) { best = { contrast: c, ratio: r }; break; }
  }
  contrast = Math.round(Math.min(1, best.contrast) * 1000) / 1000;
  // a pen that can't thin its bars enough grows its stems less
  if (best.ratio > wanted + 1e-4) vertical = horizontal / best.ratio;
  const stroke = penStrokes(1, contrast, p.penAngle);
  const weight = Math.max(8, Math.min(240, Math.round((vertical / stroke.vertical) * 10) / 10));
  const width = weightClass > base ? Math.round(p.width * (widthFactor(weightClass) / widthFactor(base)) * 1000) / 1000 : p.width;
  return { weight, contrast, width, ...penStrokes(weight, contrast, p.penAngle) };
}

/**
 * The pen for every weight class of this font. Stems follow STEM_RATIOS relative to the font's own
 * weight class; bars stay thin enough to keep counters open, with contrast taking up the difference.
 * A weight heavier than the font is unavailable once its stem can't grow by at least 4% over the next
 * lighter weight, or when the font's bars already fill its x-height.
 */
export function penPlans(doc: FontDoc): Record<number, PenPlan> {
  const base = fontNames(doc).weight;
  const full = penStrokes(doc.params.weight, doc.params.contrast, doc.params.penAngle).horizontal >= horizontalLimit(doc) * 1.02;
  const plans: Record<number, PenPlan> = {};
  let previous = 0;
  for (const w of FAMILY_WEIGHTS) {
    const plan = planFor(doc, w, base);
    const available = w <= base || (!full && plan.vertical >= previous * 1.04 && plan.weight < 240);
    plans[w] = { ...plan, available };
    if (available) previous = plan.vertical;
  }
  return plans;
}

/** The slant a family's italics get by default. */
export const italicSlantOf = (doc: FontDoc) => (fontNames(doc).italic && doc.params.slant > 0.5 ? doc.params.slant : DEFAULT_ITALIC_SLANT);

/** A custom style name without weight or italic words ("Light Condensed" → "Condensed"): it joins the family name. */
export function styleSuffix(doc: FontDoc) {
  const words = (doc.info?.style ?? "").trim().split(/\s+/).filter(Boolean);
  const drop = new Set([...Object.values(WEIGHT_NAMES), "Italic", "Oblique", "Regular", "Normal", "Book"].map((x) => x.toLowerCase()));
  return words.filter((x) => !drop.has(x.toLowerCase())).join(" ");
}

/** The family name every member gets: the font's family, plus a custom style like "Condensed". */
export const memberFamily = (doc: FontDoc) => [fontNames(doc).family, styleSuffix(doc)].filter(Boolean).join(" ").slice(0, 63);

/** One member of the family: the same font with its pen changed for the weight, slanted for italics, named to match. */
export function familyMember(doc: FontDoc, weight: number, italic: boolean, slant = italicSlantOf(doc), plans = penPlans(doc)): FontDoc {
  const base = fontNames(doc);
  // an upright from a slanted font stands up straight; from an upright font it keeps its own slant
  const upright = base.italic ? 0 : doc.params.slant;
  const { style: _style, ...info } = doc.info ?? {};
  const pen = plans[weight];
  return {
    ...doc,
    params: { ...doc.params, weight: pen.weight, contrast: pen.contrast, width: pen.width, slant: italic ? slant : upright },
    info: { ...info, family: memberFamily(doc), weight, italic },
  };
}

/** Every style asked for that this font can make, lightest first, each upright before its italic. */
export function familyMembers(doc: FontDoc, options: FamilyOptions): FontDoc[] {
  const plans = penPlans(doc);
  const weights = [...new Set(options.weights)].filter((w) => plans[w]?.available).sort((a, b) => a - b);
  return weights.flatMap((w) => (options.italic ? [false, true] : [false]).map((italic) => familyMember(doc, w, italic, options.slant, plans)));
}

/**
 * The characters the font file maps, as a CSS unicode-range. Small gaps are bridged: the range only
 * tells the browser when to download the font, and a character the font lacks falls back either way.
 */
export function unicodeRange(doc: FontDoc): string {
  const points = new Set([0x20, 0xa0]);
  for (const ch of new Set([...CHARSET, ...Object.keys(doc.glyphs)])) if (compileGlyph(doc, ch)?.contours.length) points.add(ch.codePointAt(0)!);
  const sorted = [...points].sort((a, b) => a - b);
  const hex = (n: number) => n.toString(16).toUpperCase().padStart(4, "0");
  const ranges: string[] = [];
  for (let i = 0; i < sorted.length;) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] - sorted[j] <= 128) j++;
    ranges.push(i === j ? `U+${hex(sorted[i])}` : `U+${hex(sorted[i])}-${hex(sorted[j])}`);
    i = j + 1;
  }
  return ranges.join(", ");
}

/** A quoted CSS string: quotes and backslashes escaped, control characters as hex escapes (NUL can't appear in CSS). */
export const cssString = (s: string) =>
  `"${s.replace(/[\\"]/g, (c) => "\\" + c).replace(/[\u0000-\u001f\u007f]/g, (c) => (c === "\u0000" ? "\uFFFD" : `\\${c.charCodeAt(0).toString(16)} `))}"`;

/** One @font-face rule; `formats` are the files next to the CSS, best first. */
export function fontFaceRule(names: FontNames, base: string, formats: FontFormat[], range?: string): string {
  const src = formats.map((f) => `url(${cssString(`${base}.${f}`)}) format("${f === "woff2" ? "woff2" : "opentype"}")`);
  return [
    "@font-face {",
    `  font-family: ${cssString(names.family)};`,
    `  src: ${src.join(",\n       ")};`,
    `  font-weight: ${names.weight};`,
    `  font-style: ${names.italic ? "italic" : "normal"};`,
    "  font-display: swap;",
    ...(range ? [`  unicode-range: ${range};`] : []),
    "}",
  ].join("\n");
}

/** A stylesheet for fonts sitting next to it. Names only appear inside quoted strings, never in comments. */
export function fontFaceCss(fonts: Pick<BuiltFont, "names" | "base" | "unicodeRange">[], formats: FontFormat[]): string {
  const order: FontFormat[] = (["woff2", "otf"] as const).filter((f) => formats.includes(f));
  const rules = fonts.map((f) => fontFaceRule(f.names, f.base, order, f.unicodeRange));
  return `/* Made with create. Use the font-family name below in your CSS, followed by a fallback such as sans-serif. */\n\n${rules.join("\n\n")}\n`;
}

/** File names stay plain ASCII: the PostScript name, or the family's ASCII letters. */
export const familyFileName = (doc: FontDoc) => ascii(fontNames(doc).family).replace(/[^A-Za-z0-9]/g, "") || fontNames(doc).postScript.split("-")[0];

/** Builds the font's files in the given formats. */
export function buildFiles(doc: FontDoc, formats: FontFormat[]): BuiltFont {
  const names = fontNames(doc);
  const otf = buildFont(doc);
  return {
    base: names.postScript,
    names,
    otf: formats.includes("otf") ? new Uint8Array(otf) : undefined,
    woff2: formats.includes("woff2") ? woff2(otf) : undefined,
    unicodeRange: unicodeRange(doc),
  };
}