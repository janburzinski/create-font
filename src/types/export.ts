import type { FontNames } from "./font";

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

export interface FamilyExport extends FamilyOptions {
  formats: FontFormat[];
  css: boolean;
}

export interface FamilyProgress {
  done: number;
  total: number;
  /** the style just started, e.g. "Bold Italic" */
  style: string;
}

export interface Measured {
  xMin: number; yMin: number; xMax: number; yMax: number;
  advanceMax: number; minLsb: number; minRsb: number; maxExtent: number;
}

export interface Vertical {
  typoAscender: number; typoDescender: number; lineGap: number;
  hheaAscender: number; hheaDescender: number;
  winAscent: number; winDescent: number;
}

export interface CffInfo {
  postScript: string; fullName: string; family: string; weightName: string; notice?: string;
  bbox: [number, number, number, number]; italicAngle: number; underlinePosition: number; underlineThickness: number;
  blues: number[]; otherBlues: number[]; stdHW: number; stdVW: number;
}

export interface TextImageOptions {
  /** font size in CSS pixels */
  size: number;
  /** line height as a multiple of the size */
  leading: number;
  /** extra space after every letter, in em (CSS letter-spacing) */
  tracking?: number;
  /** wrap lines like a text box of this width, in CSS pixels */
  maxWidth?: number;
  ink: string;
  /** omitted: a transparent background */
  background?: string;
}

export interface TextImage {
  svg: string;
  width: number;
  height: number;
  /** characters the font doesn't have, left out of the image (the text box shows them in a fallback font) */
  missing: string[];
}

export interface BrotliOptions {
  /** offsets where the data changes character (font tables): each part gets its own prefix codes */
  boundaries?: number[];
}

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}
