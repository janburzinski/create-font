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

/** The pen width a weight class asks for on autoWeight's scale (100 → 10 units, 900 → 200). */
const penScale = (weightClass: number) => 10 + (weightClass - 100) / 4.2;

/**
 * The pen width for another weight of this font: scaled by the ratio between the two weights on
 * autoWeight's scale, so a font drawn lighter or heavier than its weight class keeps that character.
 */
export function penWeightFor(doc: FontDoc, weightClass: number) {
  const ratio = penScale(weightClass) / penScale(fontNames(doc).weight);
  return Math.max(8, Math.min(240, Math.round(doc.params.weight * ratio * 10) / 10));
}

/** The slant a family's italics get by default. */
export const italicSlantOf = (doc: FontDoc) => (fontNames(doc).italic && doc.params.slant > 0.5 ? doc.params.slant : DEFAULT_ITALIC_SLANT);

/** One member of the family: the same font with the pen weight and slant changed and names to match. */
export function familyMember(doc: FontDoc, weight: number, italic: boolean, slant = italicSlantOf(doc)): FontDoc {
  const base = fontNames(doc);
  // an upright from a slanted font stands up straight; from an upright font it keeps its own slant
  const upright = base.italic ? 0 : doc.params.slant;
  const { style: _style, ...info } = doc.info ?? {};
  return {
    ...doc,
    params: { ...doc.params, weight: weight === base.weight ? doc.params.weight : penWeightFor(doc, weight), slant: italic ? slant : upright },
    info: { ...info, family: base.family, weight, italic },
  };
}

/** Every style asked for, lightest first, each upright before its italic. */
export function familyMembers(doc: FontDoc, options: FamilyOptions): FontDoc[] {
  const weights = [...new Set(options.weights)].filter((w) => WEIGHT_NAMES[w]).sort((a, b) => a - b);
  return weights.flatMap((w) => (options.italic ? [false, true] : [false]).map((italic) => familyMember(doc, w, italic, options.slant)));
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

const cssString = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]/g, " ")}"`;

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

/** A stylesheet for fonts sitting next to it, with how to use the family. */
export function fontFaceCss(fonts: Pick<BuiltFont, "names" | "base" | "unicodeRange">[], formats: FontFormat[]): string {
  const family = fonts[0]?.names.family ?? "Untitled";
  const order: FontFormat[] = (["woff2", "otf"] as const).filter((f) => formats.includes(f));
  const rules = fonts.map((f) => fontFaceRule(f.names, f.base, order, f.unicodeRange));
  return `/* ${family}, made with create. Use it with: font-family: ${cssString(family)}, sans-serif; */\n\n${rules.join("\n\n")}\n`;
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