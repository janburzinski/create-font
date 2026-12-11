import { roundnessFactor } from "./rounding";
import type { GlyphPath, Metrics, Params, PathNode } from "../types/font";
import { uid } from "./id";
import type { Mark } from "./marks";

/**
 * Skeleton templates. Every glyph is drawn as centre lines that the stroker
 * expands with the pen. Coordinates are font units, y up, and use:
 * w glyph width, x x-height, c cap height, a ascender, d descender,
 * o overshoot, h half the pen weight, t the inset a terminal needs.
 *
 * Commands: M x y, L x y, C x1 y1 x2 y2 x y, Z,
 * A cx cy rx ry fromDeg toDeg (elliptical arc, joins the current point),
 * E cx cy rx ry (closed ellipse), D cx cy r (filled dot).
 * Expressions must not contain spaces.
 */
export interface GlyphSpec {
  w: number;
  v?: Record<string, string>;
  p: string[];
  /** composite: base glyph plus marks */
  ref?: string;
  marks?: Mark[];
  /** composite of i or j without the dot (ı), for accents to sit on */
  dotless?: boolean;
  /** small glyphs (superscripts, fractions, ™): drawn with a lighter pen in heavy weights */
  small?: boolean;
}

const R = "(x/2-h+o)/2";

export const TEMPLATES: Record<string, GlyphSpec> = {
  a: { w: 380, p: ["E w/2 x/2 w/2 x/2-h+o", "M w x-t L w t"] },
  b: { w: 380, p: ["M 0 a-t L 0 t", "E w/2 x/2 w/2 x/2-h+o"] },
  c: { w: 360, p: ["A w/2 x/2 w/2 x/2-h+o 48 312"] },
  d: { w: 380, p: ["E w/2 x/2 w/2 x/2-h+o", "M w a-t L w t"] },
  e: { w: 380, p: ["M 0 x/2 L w x/2 A w/2 x/2 w/2 x/2-h+o 0 318"] },
  f: { w: 230, v: { r: "100" }, p: ["M 80 t L 80 a-h-r A 80+r a-h-r r r 180 55", "M 0 x-h L 210 x-h"] },
  g: { w: 380, v: { r: "x*0.3" }, p: ["E w/2 x/2 w/2 x/2-h+o", "M w x-t L w d+h+r A w/2 d+h+r w/2 r-o 0 -158"] },
  h: { w: 360, v: { r: "w*0.45" }, p: ["M 0 a-t L 0 t", "M 0 x-h-r A w/2 x-h-r w/2 r+o 180 0 L w t"] },
  i: { w: 0, p: ["M 0 x-t L 0 t", "D 0 x+100+h h*1.15"] },
  j: { w: 150, v: { r: "110" }, p: ["M w x-t L w d+h+r A w-r d+h+r r r 0 -165", "D w x+100+h h*1.15"] },
  k: { w: 360, p: ["M 0 a-t L 0 t", "M w*0.96 x-t L 0 x*0.3", "M w*0.32 x*0.52 L w t"] },
  l: { w: 0, p: ["M 0 a-t L 0 t"] },
  m: { w: 600, v: { r: "w*0.24" }, p: ["M 0 x-t L 0 t", "M 0 x-h-r A w/4 x-h-r w/4 r+o 180 0 L w/2 t", "M w/2 x-h-r A w*0.75 x-h-r w/4 r+o 180 0 L w t"] },
  n: { w: 360, v: { r: "w*0.45" }, p: ["M 0 x-t L 0 t", "M 0 x-h-r A w/2 x-h-r w/2 r+o 180 0 L w t"] },
  o: { w: 400, p: ["E w/2 x/2 w/2 x/2-h+o"] },
  p: { w: 380, p: ["M 0 x-t L 0 d+t", "E w/2 x/2 w/2 x/2-h+o"] },
  q: { w: 380, p: ["E w/2 x/2 w/2 x/2-h+o", "M w x-t L w d+t"] },
  r: { w: 230, v: { r: "w*0.6" }, p: ["M 0 x-t L 0 t", "M 0 x-h-r A r x-h-r r r+o 180 62"] },
  s: { w: 320, v: { R }, p: ["A w/2 x/2+R w/2 R 28 270 A w/2 x/2-R w/2 R 90 -152"] },
  t: { w: 220, v: { r: "90" }, p: ["M 80 x+170 L 80 h+r A 80+r h+r r r+o 180 290", "M 0 x-h L 210 x-h"] },
  u: { w: 360, v: { r: "w*0.45" }, p: ["M 0 x-t L 0 h+r A w/2 h+r w/2 r+o 180 360", "M w x-t L w t"] },
  v: { w: 400, p: ["M 0 x-t L w/2 h*0.5 L w x-t"] },
  w: { w: 620, p: ["M 0 x-t L w*0.25 h*0.5 L w/2 x*0.82 L w*0.75 h*0.5 L w x-t"] },
  x: { w: 380, p: ["M 0 x-t L w t", "M w x-t L 0 t"] },
  y: { w: 400, p: ["M w x-t L w*0.12 d+t", "M 0 x-t L w*0.4 h*0.4"] },
  z: { w: 340, p: ["M 0 x-h L w x-h L 0 h L w h"] },

  A: { w: 560, p: ["M 0 t L w/2 c-h*0.5 L w t", "M w*0.17 c*0.3 L w*0.83 c*0.3"] },
  B: { w: 440, v: { m: "c*0.54", r1: "(c-h-m)/2", r2: "(m-h)/2" }, p: ["M 0 m L 0 c-h L w*0.88-r1 c-h A w*0.88-r1 c-h-r1 r1 r1 90 -90 L 0 m", "M 0 m L 0 h L w-r2 h A w-r2 h+r2 r2 r2 -90 90 L 0 m"] },
  C: { w: 580, p: ["A w/2 c/2 w/2 c/2-h+o 46 314"] },
  D: { w: 540, v: { r: "(c-2*h)*0.46" }, p: ["M 0 h L 0 c-h L w-r c-h A w-r c-h-r r r 90 0 L w h+r A w-r h+r r r 0 -90 Z"] },
  E: { w: 440, p: ["M w c-h L 0 c-h L 0 h L w h", "M 0 c*0.51 L w*0.86 c*0.51"] },
  F: { w: 430, p: ["M w c-h L 0 c-h L 0 t", "M 0 c*0.5 L w*0.84 c*0.5"] },
  G: { w: 600, p: ["A w/2 c/2 w/2 c/2-h+o 46 360 L w*0.56 c/2"] },
  H: { w: 500, p: ["M 0 c-t L 0 t", "M w c-t L w t", "M 0 c*0.5 L w c*0.5"] },
  I: { w: 0, p: ["M 0 c-t L 0 t"] },
  J: { w: 360, v: { r: "w/2" }, p: ["M w c-t L w h+r A w/2 h+r w/2 r+o 0 -172"] },
  K: { w: 480, p: ["M 0 c-t L 0 t", "M w c-t L 0 c*0.36", "M w*0.3 c*0.56 L w t"] },
  L: { w: 400, p: ["M 0 c-t L 0 h L w h"] },
  M: { w: 640, p: ["M 0 t L 0 c-h L w/2 c*0.22 L w c-h L w t"] },
  N: { w: 520, p: ["M 0 t L 0 c-h L w h L w c-t"] },
  O: { w: 660, p: ["E w/2 c/2 w/2 c/2-h+o"] },
  P: { w: 440, v: { r: "(c-h-c*0.42)/2" }, p: ["M 0 t L 0 c-h L w-r c-h A w-r c-h-r r r 90 -90 L 0 c-h-2*r"] },
  Q: { w: 660, p: ["E w/2 c/2 w/2 c/2-h+o", "M w*0.6 c*0.24 L w+20 -40"] },
  R: { w: 450, v: { r: "(c-h-c*0.42)/2" }, p: ["M 0 t L 0 c-h L w-r c-h A w-r c-h-r r r 90 -90 L 0 c-h-2*r", "M w*0.42 c*0.42 L w t"] },
  S: { w: 480, v: { R: "(c/2-h+o)/2" }, p: ["A w/2 c/2+R w*0.46 R 32 270 A w/2 c/2-R w/2 R 90 -148"] },
  T: { w: 520, p: ["M 0 c-h L w c-h", "M w/2 c-h L w/2 t"] },
  U: { w: 520, v: { r: "w/2" }, p: ["M 0 c-t L 0 h+r A w/2 h+r w/2 r+o 180 360 L w c-t"] },
  V: { w: 560, p: ["M 0 c-t L w/2 h*0.5 L w c-t"] },
  W: { w: 840, p: ["M 0 c-t L w*0.24 h*0.5 L w/2 c-h L w*0.76 h*0.5 L w c-t"] },
  X: { w: 520, p: ["M 0 c-t L w t", "M w c-t L 0 t"] },
  Y: { w: 540, p: ["M 0 c-t L w/2 c*0.45 L w c-t", "M w/2 c*0.45 L w/2 t"] },
  Z: { w: 480, p: ["M 0 c-h L w c-h L 0 h L w h"] },

  "0": { w: 440, p: ["E w/2 c/2 w/2 c/2-h+o"] },
  "1": { w: 200, p: ["M w*0.05 c*0.78 L w c-h L w t"] },
  "2": { w: 440, v: { r: "w*0.46" }, p: ["A w/2 c-h-r w/2 r+o 158 -28 L 0 h L w h"] },
  "3": { w: 420, v: { r1: "(c-2*h)*0.23", r2: "(c-2*h)*0.27" }, p: ["A w/2 c-h-r1 w*0.44 r1+o 150 -90 A w/2 h+r2 w/2 r2+o 90 -150"] },
  "4": { w: 460, p: ["M w*0.74 t L w*0.74 c-h L 0 c*0.3 L w c*0.3"] },
  "5": { w: 430, v: { r: "c*0.31" }, p: ["M w*0.92 c-h L w*0.1 c-h L w*0.04 c*0.56 A w/2 h+r w/2 r+o 145 -150"] },
  "6": { w: 440, v: { r: "c*0.31" }, p: ["E w/2 h+r w/2 r+o", "M 0 h+r C 0 c*0.78 w*0.3 c-h w*0.82 c-h"] },
  "7": { w: 440, p: ["M 0 c-h L w c-h L w*0.3 t"] },
  "8": { w: 440, v: { r1: "(c-2*h)*0.23", r2: "(c-2*h)*0.27" }, p: ["E w/2 c-h-r1 w*0.42 r1+o", "E w/2 h+r2 w/2 r2+o"] },
  "9": { w: 440, v: { r: "c*0.31" }, p: ["E w/2 c-h-r w/2 r+o", "M w c-h-r C w c*0.22 w*0.7 h w*0.18 h"] },

  ".": { w: 0, p: ["D 0 h*1.2 h*1.2"] },
  ",": { w: 0, p: ["D 0 h*1.2 h*1.2", "M h*0.3 h*1.2 L -h*0.7 -130"] },
  ":": { w: 0, p: ["D 0 h*1.2 h*1.2", "D 0 x-h*1.2 h*1.2"] },
  ";": { w: 0, p: ["D 0 x-h*1.2 h*1.2", "D 0 h*1.2 h*1.2", "M h*0.3 h*1.2 L -h*0.7 -130"] },
  "!": { w: 0, p: ["M 0 c-t L 0 c*0.3", "D 0 h*1.2 h*1.2"] },
  "?": { w: 380, v: { r: "c*0.21" }, p: ["A w/2 c-h-r w/2 r+o 160 -90 L w/2 c*0.28", "D w/2 h*1.2 h*1.2"] },
  "'": { w: 0, p: ["M 0 c-t L 0 c*0.7"] },
  '"': { w: 150, p: ["M 0 c-t L 0 c*0.7", "M w c-t L w c*0.7"] },
  "-": { w: 240, p: ["M 0 x*0.5 L w x*0.5"] },
  "–": { w: 480, p: ["M 0 x*0.5 L w x*0.5"] },
  "(": { w: 150, p: ["M w a-t C -w*0.15 a*0.6 -w*0.15 d*0.45 w d+t"] },
  ")": { w: 150, p: ["M 0 a-t C w*1.15 a*0.6 w*1.15 d*0.45 0 d+t"] },
  "[": { w: 140, p: ["M w a-h L 0 a-h L 0 d+h L w d+h"] },
  "]": { w: 140, p: ["M 0 a-h L w a-h L w d+h L 0 d+h"] },
  "/": { w: 320, p: ["M 0 d+t L w a-t"] },
  "\\": { w: 320, p: ["M 0 a-t L w d+t"] },
  "&": { w: 520, p: ["M w t L w*0.16 c*0.64 C 0 c*0.82 w*0.12 c-h w*0.36 c-h C w*0.62 c-h w*0.7 c*0.8 w*0.5 c*0.66 L w*0.12 c*0.36 C -w*0.04 c*0.2 w*0.08 h w*0.38 h C w*0.64 h w*0.84 c*0.2 w*0.92 c*0.4"] },
  "#": { w: 480, p: ["M w*0.36 c-t L w*0.22 t", "M w*0.78 c-t L w*0.64 t", "M 0 c*0.64 L w c*0.64", "M 0 c*0.34 L w c*0.34"] },
  "%": { w: 600, p: ["E w*0.18 c*0.76 w*0.16 c*0.2", "E w*0.82 c*0.24 w*0.16 c*0.2", "M w*0.08 t L w*0.92 c-t"] },
  "+": { w: 420, v: { m: "c*0.38" }, p: ["M 0 m L w m", "M w/2 m-w/2 L w/2 m+w/2"] },
  "=": { w: 420, v: { m: "c*0.38" }, p: ["M 0 m+80 L w m+80", "M 0 m-80 L w m-80"] },
  "*": { w: 340, v: { m: "c*0.72", r: "w/2" }, p: ["M w/2 m+r L w/2 m-r", "M w/2-r*0.87 m+r*0.5 L w/2+r*0.87 m-r*0.5", "M w/2-r*0.87 m-r*0.5 L w/2+r*0.87 m+r*0.5"] },
  _: { w: 480, p: ["M 0 d*0.5 L w d*0.5"] },
  "<": { w: 380, v: { m: "c*0.38" }, p: ["M w m+w*0.55 L 0 m L w m-w*0.55"] },
  ">": { w: 380, v: { m: "c*0.38" }, p: ["M 0 m+w*0.55 L w m L 0 m-w*0.55"] },
  "@": { w: 760, v: { r: "x*0.32" }, p: ["E w*0.48 c*0.38 w*0.14 r", "M w*0.62 c*0.38+r L w*0.62 c*0.24 C w*0.62 c*0.08 w*0.92 c*0.08 w*0.94 c*0.36 C w*0.98 c*0.8 w*0.68 c-h w*0.46 c-h C w*0.14 c-h 0 c*0.66 0 c*0.4 C 0 c*0.1 w*0.2 -h*2 w*0.5 -h*2 C w*0.64 -h*2 w*0.74 -h w*0.8 h*0.5"] },
  $: { w: 480, v: { R: "(c/2-h+o)/2" }, p: ["A w/2 c/2+R w*0.46 R 32 270 A w/2 c/2-R w/2 R 90 -148", "M w/2 c+70 L w/2 -70"] },
  "€": { w: 560, p: ["A w*0.56 c/2 w*0.48 c/2-h+o 46 314", "M 0 c*0.58 L w*0.66 c*0.58", "M 0 c*0.4 L w*0.6 c*0.4"] },

  ...composites(),

  // quotes: the comma, raised or turned
  "‘": { w: 0, p: ["D 0 c-h*2.2-130 h*1.2", "M -h*0.3 c-h*2.2-130 L h*0.7 c-h"] },
  "’": { w: 0, p: ["D 0 c-h*1.2 h*1.2", "M h*0.3 c-h*1.2 L -h*0.7 c-h*2.4-130"] },
  "‚": { w: 0, p: ["D 0 h*1.2 h*1.2", "M h*0.3 h*1.2 L -h*0.7 -130"] },
  "“": { w: 150, p: ["D 0 c-h*2.2-130 h*1.2", "M -h*0.3 c-h*2.2-130 L h*0.7 c-h", "D w c-h*2.2-130 h*1.2", "M w-h*0.3 c-h*2.2-130 L w+h*0.7 c-h"] },
  "”": { w: 150, p: ["D 0 c-h*1.2 h*1.2", "M h*0.3 c-h*1.2 L -h*0.7 c-h*2.4-130", "D w c-h*1.2 h*1.2", "M w+h*0.3 c-h*1.2 L w-h*0.7 c-h*2.4-130"] },
  "„": { w: 150, p: ["D 0 h*1.2 h*1.2", "M h*0.3 h*1.2 L -h*0.7 -130", "D w h*1.2 h*1.2", "M w+h*0.3 h*1.2 L w-h*0.7 -130"] },
  "«": { w: 380, v: { m: "x*0.5" }, p: ["M w*0.42 m+150 L 0 m L w*0.42 m-150", "M w m+150 L w*0.58 m L w m-150"] },
  "»": { w: 380, v: { m: "x*0.5" }, p: ["M 0 m+150 L w*0.42 m L 0 m-150", "M w*0.58 m+150 L w m L w*0.58 m-150"] },
  "‹": { w: 170, v: { m: "x*0.5" }, p: ["M w m+150 L 0 m L w m-150"] },
  "›": { w: 170, v: { m: "x*0.5" }, p: ["M 0 m+150 L w m L 0 m-150"] },
  "—": { w: 880, p: ["M 0 x*0.5 L w x*0.5"] },
  "…": { w: 560, p: ["D 0 h*1.2 h*1.2", "D w/2 h*1.2 h*1.2", "D w h*1.2 h*1.2"] },
  "•": { w: 0, p: ["D 0 x*0.5 Math.max(h*2,70)"] },
  "·": { w: 0, p: ["D 0 x*0.5 h*1.2"] },
  "¡": { w: 0, p: ["D 0 x-h*1.2 h*1.2", "M 0 x*0.62-h L 0 d*0.55+t"] },
  "¿": { w: 380, v: { r: "c*0.21" }, p: ["A w/2 x-c+h+r w/2 r+o 340 90 L w/2 x-c*0.28", "D w/2 x-h*1.2 h*1.2"] },
  "{": { w: 180, v: { m: "(a+d)/2" }, p: ["M w a-h C w*0.2 a-h w*0.55 m+40 0 m C w*0.55 m-40 w*0.2 d+h w d+h"] },
  "}": { w: 180, v: { m: "(a+d)/2" }, p: ["M 0 a-h C w*0.8 a-h w*0.45 m+40 w m C w*0.45 m-40 w*0.8 d+h 0 d+h"] },
  "|": { w: 0, p: ["M 0 a-t L 0 d+t"] },
  "~": { w: 420, v: { m: "x*0.5" }, p: ["M 0 m-35 C w*0.3 m+90 w*0.7 m-90 w m+35"] },
  "^": { w: 380, p: ["M 0 c*0.55 L w/2 c-h L w c*0.55"] },
  "`": { w: 80, p: ["M 0 c-h L w c-150"] },
  "°": { w: 0, v: { r: "Math.max(60,h*1.5)" }, p: ["E 0 c-r-h r r"] },
  "×": { w: 300, v: { m: "c*0.38" }, p: ["M 0 m+w/2 L w m-w/2", "M 0 m-w/2 L w m+w/2"] },
  "÷": { w: 420, v: { m: "c*0.38" }, p: ["M 0 m L w m", "D w/2 m+h*2.2+70 h*1.15", "D w/2 m-h*2.2-70 h*1.15"] },
  "±": { w: 420, v: { m: "c*0.5" }, p: ["M 0 m L w m", "M w/2 m-w*0.4 L w/2 m+w*0.4", "M 0 h L w h"] },
  "£": { w: 460, v: { r: "w*0.3" }, p: ["A w*0.6 c-h-r r r+o 15 180 L w*0.3 c*0.3 C w*0.3 h*2.5 w*0.15 h 0 h L w h", "M 0 c*0.46 L w*0.7 c*0.46"] },
  "¥": { w: 540, p: ["M 0 c-t L w/2 c*0.45 L w c-t", "M w/2 c*0.45 L w/2 t", "M w*0.2 c*0.36 L w*0.8 c*0.36", "M w*0.2 c*0.2 L w*0.8 c*0.2"] },
  "¢": { w: 360, p: ["A w/2 x/2 w/2 x/2-h+o 48 312", "M w*0.56 x+70 L w*0.44 -70"] },
  "©": { w: 760, p: ["E w/2 c/2 w/2 c/2", "A w/2 c/2 w*0.2 c*0.22 50 310"] },
  "®": { w: 760, p: ["E w/2 c/2 w/2 c/2", "M w*0.38 c*0.25 L w*0.38 c*0.75 L w*0.5 c*0.75 A w*0.5 c*0.63 c*0.12 c*0.12 90 -90 L w*0.38 c*0.51", "M w*0.5 c*0.51 L w*0.64 c*0.25"] },

  æ: { w: 640, p: ["E w*0.25 x/2 w*0.25 x/2-h+o", "M w/2 x-t L w/2 t", "M w/2 x/2 L w x/2 A w*0.75 x/2 w*0.25 x/2-h+o 0 318"] },
  œ: { w: 680, p: ["E w*0.25 x/2 w*0.25 x/2-h+o", "M w/2 x/2 L w x/2 A w*0.75 x/2 w*0.25 x/2-h+o 0 318"] },
  Æ: { w: 760, p: ["M 0 t L w*0.45 c-h L w c-h", "M w*0.45 c-h L w*0.45 h L w h", "M w*0.45 c*0.51 L w*0.9 c*0.51", "M w*0.14 c*0.3 L w*0.45 c*0.3"] },
  Œ: { w: 900, p: ["A w*0.33 c/2 w*0.33 c/2-h+o 70 290", "M w c-h L w*0.5 c-h L w*0.5 h L w h", "M w*0.5 c*0.51 L w*0.9 c*0.51"] },
  ß: { w: 420, v: { r: "(c-h)*0.25" }, p: ["M 0 t L 0 c-r A w*0.42 c-r w*0.42 r+o 180 -90 A w*0.47 h+r w*0.47 r+o 90 -150"] },
  // Icelandic: eth (a round bowl with a curved, crossed stem) and thorn
  ð: { w: 400, p: ["E w/2 x*0.42 w/2 x*0.42-h+o", "M w*0.28 a-h C w*0.75 a*0.82 w x*0.75 w x*0.42", "M w*0.3 a*0.68 L w*0.8 a*0.88"] },
  þ: { w: 380, p: ["M 0 a-t L 0 d+t", "E w/2 x/2 w/2 x/2-h+o"] },
  Þ: { w: 440, v: { r: "(c*0.58-c*0.2)/2" }, p: ["M 0 c-t L 0 t", "M 0 c*0.78 L w-r c*0.78 A w-r c*0.78-r r r 90 -90 L 0 c*0.78-2*r"] },

  // symbols
  "§": { w: 380, v: { r: "(c-2*h)/6" }, p: ["A w/2 c-h-r w/2 r 25 270", "E w/2 c-h-3*r w/2 r", "A w/2 h+r w/2 r 90 -155"] },
  "¶": { w: 420, p: ["M w*0.55 c-h L w*0.55 t", "M w c-h L w t", "M w*0.32 c-h L w c-h", "D w*0.32 c-h-w*0.2 w*0.24"] },
  "™": { small: true, w: 560, p: ["M 0 c-h L w*0.38 c-h", "M w*0.19 c-h L w*0.19 c*0.6+t", "M w*0.5 c*0.6+t L w*0.5 c-h L w*0.75 c*0.74 L w c-h L w c*0.6+t"] },
  "†": { w: 360, p: ["M w/2 c-t L w/2 d*0.6+t", "M 0 c*0.66 L w c*0.66"] },
  "‡": { w: 360, p: ["M w/2 c-t L w/2 d*0.6+t", "M 0 c*0.7 L w c*0.7", "M 0 c*0.18 L w c*0.18"] },
  "‰": { small: true, w: 840, p: ["E w*0.13 c*0.76 w*0.12 c*0.2", "E w*0.55 c*0.24 w*0.12 c*0.2", "E w*0.87 c*0.24 w*0.12 c*0.2", "M w*0.06 t L w*0.66 c-t"] },
  "−": { w: 420, v: { m: "c*0.38" }, p: ["M 0 m L w m"] },
  "ª": { small: true, w: 260, p: ["E w/2 c*0.7 w/2 c*0.16", "M w c*0.86 L w c*0.54+h*0.5", "M 0 c*0.4 L w c*0.4"] },
  "º": { small: true, w: 280, p: ["E w/2 c*0.7 w/2 c*0.16", "M 0 c*0.4 L w c*0.4"] },
  "¹": { small: true, w: 150, v: { b: "c*0.42" }, p: ["M 0 c*0.88 L w c-h L w b+t"] },
  "²": { small: true, w: 270, v: { b: "c*0.42", r: "(c-b)*0.24" }, p: ["A w/2 c-h-r w/2 r+o 158 -28 L 0 b+h L w b+h"] },
  "³": { small: true, w: 260, v: { b: "c*0.42", r1: "(c-b-2*h)*0.23", r2: "(c-b-2*h)*0.27" }, p: ["A w/2 c-h-r1 w*0.44 r1+o 150 -90 A w/2 b+h+r2 w/2 r2+o 90 -150"] },
  "¼": { small: true, w: 760, v: { b: "c*0.42" }, p: ["M 0 c*0.88 L w*0.17 c-h L w*0.17 b+t", "M w*0.14 t L w*0.82 c-t", "M w*0.92 t L w*0.92 c*0.5-h L w*0.6 c*0.18 L w c*0.18"] },
  "½": { small: true, w: 760, v: { b: "c*0.42", r: "c*0.13" }, p: ["M 0 c*0.88 L w*0.17 c-h L w*0.17 b+t", "M w*0.14 t L w*0.82 c-t", "A w*0.8 c*0.58-h-r w*0.18 r+o 158 -28 L w*0.62 h L w h"] },
  "¾": { small: true, w: 800, v: { b: "c*0.42", r1: "(c-b-2*h)*0.23", r2: "(c-b-2*h)*0.27" }, p: ["A w*0.15 c-h-r1 w*0.14 r1+o 150 -90 A w*0.15 b+h+r2 w*0.15 r2+o 90 -150", "M w*0.18 t L w*0.84 c-t", "M w*0.92 t L w*0.92 c*0.5-h L w*0.62 c*0.18 L w c*0.18"] },
  "µ": { w: 360, v: { r: "w*0.45" }, p: ["M 0 x-t L 0 d+t", "M 0 h+r A w/2 h+r w/2 r+o 180 360", "M w x-t L w t"] },
  "¬": { w: 420, p: ["M 0 c*0.46 L w c*0.46 L w c*0.24"] },
  "¦": { w: 0, v: { m: "(a+d)/2" }, p: ["M 0 a-t L 0 m+70", "M 0 m-70 L 0 d+t"] },
  "ƒ": { w: 260, v: { r: "90" }, p: ["A 120+r a-h-r r r 55 180 L 120 d+h+r A 120-r d+h+r r r 0 -125", "M 30 x-h L 220 x-h"] },
  // spacing accents, at the height they sit over lowercase letters
  "´": { w: 90, p: ["M 0 x+110+h L w x+240+h"] },
  "¨": { w: 200, p: ["D 0 x+150+h h*1.15", "D w x+150+h h*1.15"] },
  "¯": { w: 240, p: ["M 0 x+160+h L w x+160+h"] },
  "¸": { w: 150, p: ["M w*0.45 h L w*0.45 -60 C w*0.95 -60 w*0.95 -200 0 -200"] },
  "ˆ": { w: 240, p: ["M 0 x+110+h L w/2 x+230+h L w x+110+h"] },
  "˜": { w: 260, p: ["M 0 x+130+h C w*0.3 x+240+h w*0.7 x+90+h w x+200+h"] },
};

/** Accented letters: each one is its base letter plus marks, so it follows every change to the base. */
function composites(): Record<string, GlyphSpec> {
  const table: [string, string, Mark[]][] = [
    ["àèìòù", "aeıou", ["grave"]], ["ÀÈÌÒÙ", "AEIOU", ["grave"]],
    ["áćéíńóśúýź", "aceınosuyz", ["acute"]], ["ÁĆÉÍŃÓŚÚÝŹ", "ACEINOSUYZ", ["acute"]],
    ["âêîôû", "aeıou", ["circumflex"]], ["ÂÊÎÔÛ", "AEIOU", ["circumflex"]],
    ["ãñõ", "ano", ["tilde"]], ["ÃÑÕ", "ANO", ["tilde"]],
    ["äëïöüÿ", "aeıouy", ["dieresis"]], ["ÄËÏÖÜŸ", "AEIOUY", ["dieresis"]],
    ["åů", "au", ["ring"]], ["ÅŮ", "AU", ["ring"]],
    ["čěňřšž", "cenrsz", ["caron"]], ["ČĎĚŇŘŠŤŽ", "CDENRSTZ", ["caron"]],
    ["ďľť", "dlt", ["caronright"]], ["Ľ", "L", ["caronright"]],
    ["āēīū", "aeıu", ["macron"]], ["ĀĒĪŪ", "AEIU", ["macron"]],
    ["ăğ", "ag", ["breve"]], ["ĂĞ", "AG", ["breve"]],
    ["ż", "z", ["dot"]], ["ŻİĖ", "ZIE", ["dot"]], ["ė", "e", ["dot"]],
    ["őű", "ou", ["doubleacute"]], ["ŐŰ", "OU", ["doubleacute"]],
    ["çş", "cs", ["cedilla"]], ["ÇŞ", "CS", ["cedilla"]],
    ["șț", "st", ["commabelow"]], ["ȘȚ", "ST", ["commabelow"]],
    ["ąęį", "aei", ["ogonek"]], ["ĄĘĮ", "AEI", ["ogonek"]],
    ["ø", "o", ["slash"]], ["Ø", "O", ["slash"]],
    ["ł", "l", ["stroke"]], ["Ł", "L", ["stroke"]],
    ["đ", "d", ["bar"]], ["ĐÐ", "DD", ["bar"]],
    ["ķļņ", "kln", ["commabelow"]], ["ĢĶĻŅ", "GKLN", ["commabelow"]], ["ģ", "g", ["commaabove"]],
    ["ų", "u", ["ogonek"]], ["Ų", "U", ["ogonek"]],
  ];
  const out: Record<string, GlyphSpec> = { ı: { w: 0, p: [], ref: "i", dotless: true } };
  for (const [chars, bases, marks] of table) {
    [...chars].forEach((ch, i) => { out[ch] = { w: 0, p: [], ref: [...bases][i], marks }; });
  }
  return out;
}

const VAR_NAMES = ["w", "x", "c", "a", "d", "o", "h", "t"] as const;
const exprCache = new Map<string, (...args: number[]) => number>();

type Expr = (vars: number[]) => number;
const MATH: Record<string, (...v: number[]) => number> = { "Math.max": Math.max, "Math.min": Math.min, "Math.abs": Math.abs };

/** Arithmetic on numbers and named values (+ - * /, brackets, Math.max/min/abs), without eval, so the page can forbid it. */
function parseExpr(src: string, names: string[]): Expr {
  const toks = src.match(/Math\.\w+|[A-Za-z_]\w*|\d*\.?\d+(?:e[+-]?\d+)?|\S/gi) ?? [];
  let i = 0;
  const fail = (): never => { throw new Error(`Bad template formula: ${src}`); };
  const take = (t: string) => (toks[i] === t ? (i++, true) : false);
  const sum = (): Expr => {
    let left = product();
    for (;;) {
      if (take("+")) { const a = left, b = product(); left = (v) => a(v) + b(v); }
      else if (take("-")) { const a = left, b = product(); left = (v) => a(v) - b(v); }
      else return left;
    }
  };
  const product = (): Expr => {
    let left = unary();
    for (;;) {
      if (take("*")) { const a = left, b = unary(); left = (v) => a(v) * b(v); }
      else if (take("/")) { const a = left, b = unary(); left = (v) => a(v) / b(v); }
      else return left;
    }
  };
  const unary = (): Expr => {
    if (take("-")) { const a = unary(); return (v) => -a(v); }
    if (take("+")) return unary();
    return atom();
  };
  const atom = (): Expr => {
    const t = toks[i++] ?? fail();
    if (t === "(") { const e = sum(); if (!take(")")) fail(); return e; }
    if (t in MATH) {
      if (!take("(")) fail();
      const args: Expr[] = [];
      if (!take(")")) { do args.push(sum()); while (take(",")); if (!take(")")) fail(); }
      const f = MATH[t];
      return (v) => f(...args.map((a) => a(v)));
    }
    const n = Number(t);
    if (Number.isFinite(n)) return () => n;
    const at = names.lastIndexOf(t);
    if (at < 0) fail();
    return (v) => v[at];
  };
  const e = sum();
  if (i < toks.length) fail();
  return e;
}

function compileExpr(expr: string, extra: string[]): (...args: number[]) => number {
  const key = extra.join(",") + "|" + expr;
  let fn = exprCache.get(key);
  if (!fn) {
    const e = parseExpr(expr, [...VAR_NAMES, ...extra]);
    fn = (...args: number[]) => e(args);
    exprCache.set(key, fn);
  }
  return fn;
}

export interface TemplateEnv {
  metrics: Metrics;
  params: Params;
}

const isCommand = (tok: string) => /^[MLCZAED]$/.test(tok);


/** Adds an elliptical arc to the node list, as cubic segments of at most 90 degrees. */
export function appendArc(nodes: PathNode[], cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, rf: number) {
  const rad = Math.PI / 180;
  const sweep = a1 - a0;
  const n = Math.max(1, Math.ceil(Math.abs(sweep) / 90 - 1e-6));
  const step = (sweep / n) * rad;
  const k = (4 / 3) * Math.tan(step / 4) * rf;
  const pt = (a: number) => [cx + rx * Math.cos(a), cy + ry * Math.sin(a)] as const;
  const der = (a: number) => [-rx * Math.sin(a), ry * Math.cos(a)] as const;
  const start = pt(a0 * rad);
  const last = nodes[nodes.length - 1];
  if (!last || Math.hypot(last.x - start[0], last.y - start[1]) > 0.5) {
    nodes.push({ x: start[0], y: start[1] });
  }
  for (let i = 0; i < n; i++) {
    const s = a0 * rad + step * i;
    const e = s + step;
    const p1 = pt(e);
    const d0 = der(s);
    const d1 = der(e);
    const prev = nodes[nodes.length - 1];
    prev.ho = [k * d0[0], k * d0[1]];
    nodes.push({ x: p1[0], y: p1[1], hi: [-k * d1[0], -k * d1[1]] });
  }
}

function closeNodes(nodes: PathNode[]) {
  if (nodes.length > 2) {
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) < 0.5) {
      if (last.hi) first.hi = last.hi;
      nodes.pop();
    }
  }
}

export function evalSpec(spec: GlyphSpec, env: TemplateEnv): GlyphPath[] {
  const { metrics: m, params: p } = env;
  // small glyphs keep their counters open: a pen of at most 70 units, but never under 45% of the font's
  const thin = spec.small ? Math.min(1, Math.max(0.45, 70 / p.weight)) : 1;
  const h = (p.weight / 2) * thin;
  const t = p.cap === "flat" ? 0 : h;
  const base: Record<string, number> = {
    w: spec.w,
    x: m.xHeight,
    c: m.capHeight,
    a: m.ascender,
    d: m.descender,
    o: p.overshoot,
    h,
    t,
  };
  const extraNames = Object.keys(spec.v ?? {});
  const extraVals: number[] = [];
  const baseVals = VAR_NAMES.map((n) => base[n]);
  for (const name of extraNames) {
    const fn = compileExpr(spec.v![name], extraNames.slice(0, extraVals.length));
    extraVals.push(fn(...baseVals, ...extraVals));
  }
  const evaluate = (tok: string) => {
    const n = Number(tok);
    if (Number.isFinite(n)) return n;
    return compileExpr(tok, extraNames)(...baseVals, ...extraVals);
  };
  const rf = roundnessFactor(p.roundness);
  const out: GlyphPath[] = [];

  for (const src of spec.p) {
    const toks = src.trim().split(/\s+/);
    let nodes: PathNode[] = [];
    let closed = false;
    let kind: GlyphPath["kind"] = "stroke";
    const flush = () => {
      if (nodes.length >= 2 || (nodes.length === 1 && kind === "stroke")) {
        out.push({ id: uid(), kind, closed, nodes });
      }
      nodes = [];
      closed = false;
      kind = "stroke";
    };
    let i = 0;
    const num = () => evaluate(toks[i++]);
    while (i < toks.length) {
      const cmd = toks[i++];
      if (!isCommand(cmd)) throw new Error(`Bad template token "${cmd}" in "${src}"`);
      switch (cmd) {
        case "M":
          flush();
          nodes.push({ x: num(), y: num() });
          break;
        case "L":
          nodes.push({ x: num(), y: num() });
          break;
        case "C": {
          const x1 = num(), y1 = num(), x2 = num(), y2 = num(), x = num(), y = num();
          const prev = nodes[nodes.length - 1];
          prev.ho = [x1 - prev.x, y1 - prev.y];
          nodes.push({ x, y, hi: [x2 - x, y2 - y] });
          break;
        }
        case "A": {
          const cx = num(), cy = num(), rx = num(), ry = num(), a0 = num(), a1 = num();
          appendArc(nodes, cx, cy, rx, ry, a0, a1, rf);
          break;
        }
        case "E": {
          flush();
          const cx = num(), cy = num(), rx = num(), ry = num();
          appendArc(nodes, cx, cy, rx, ry, 90, 450, rf);
          closeNodes(nodes);
          closed = true;
          flush();
          break;
        }
        case "D": {
          flush();
          const cx = num(), cy = num(), r = num();
          appendArc(nodes, cx, cy, r, r, 90, 450, 1);
          closeNodes(nodes);
          closed = true;
          kind = "fill";
          flush();
          break;
        }
        case "Z":
          closeNodes(nodes);
          closed = true;
          break;
      }
    }
    flush();
  }
  if (thin < 1) for (const path of out) if (path.kind === "stroke") for (const n of path.nodes) n.w = thin;
  return out;
}

export function hasTemplate(char: string) {
  return char in TEMPLATES;
}
