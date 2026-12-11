export type Vec = [number, number];

export interface NodeRef {
  p: number;
  n: number;
}

export interface PathNode {
  x: number;
  y: number;
  /** incoming handle, relative to the node */
  hi?: Vec;
  /** outgoing handle, relative to the node */
  ho?: Vec;
  /** manual width multiplier, 1 by default */
  w?: number;
  /** pen pressure captured while writing, 0..1 */
  p?: number;
  /** true forces a corner, false forces smooth, undefined detects it */
  corner?: boolean;
  /** this corner's rounding radius, overriding the letter's */
  round?: number;
}

export type PathKind = "stroke" | "fill";

export interface GlyphPath {
  id: string;
  kind: PathKind;
  closed: boolean;
  nodes: PathNode[];
}

export type GlyphMode = "template" | "custom";
export type GlyphSource = "template" | "hand" | "edit" | "outline";

export interface Glyph {
  mode: GlyphMode;
  source: GlyphSource;
  paths: GlyphPath[];
  /** sidebearing adjustments on top of the global spacing */
  lsb: number;
  rsb: number;
  /** rounding radius for every sharp corner of the letter (corners can override it) */
  cornerRadius?: number;
}

export interface Metrics {
  upm: number;
  ascender: number;
  capHeight: number;
  xHeight: number;
  descender: number;
}

export type Cap = "round" | "flat" | "square";
export type Join = "round" | "miter" | "bevel";

export interface Params {
  weight: number;
  contrast: number;
  penAngle: number;
  pressure: number;
  width: number;
  slant: number;
  roundness: number;
  wobble: number;
  overshoot: number;
  spacing: number;
  wordSpace: number;
  /** strength of automatic kerning: 0 off, 1 evens out the white between letters */
  kerning: number;
  cap: Cap;
  join: Join;
}

export interface FontDoc {
  v: 3;
  name: string;
  metrics: Metrics;
  params: Params;
  glyphs: Record<string, Glyph>;
  sample: string;
  /** adjustments by hand between kerning classes (base letters), on top of the automatic kerning */
  kerning?: Record<string, number>;
  /** what the font file says about itself; everything has a default */
  info?: FontInfo;
}

/** Font info: names, style, version and legal text written into the exported font. */
export interface FontInfo {
  /** family name in font menus; defaults to the font's name */
  family?: string;
  /** custom style name ("Light Condensed"); defaults to the weight's name, plus Italic */
  style?: string;
  /** weight class, 100–900; defaults to what the pen weight looks like */
  weight?: number;
  /** defaults to slanted (more than 0.5°) */
  italic?: boolean;
  /** "1.000" */
  version?: string;
  designer?: string;
  designerUrl?: string;
  manufacturer?: string;
  vendorUrl?: string;
  /** four letters registered with Microsoft, if you have one */
  vendorId?: string;
  copyright?: string;
  trademark?: string;
  license?: string;
  licenseUrl?: string;
  /** what apps may do with the font when it's embedded in a document */
  embedding?: "installable" | "editable" | "preview" | "restricted";
  description?: string;
}

export interface FontMetadata {
  preview: string | null;
  glyphCount: number;
}

export interface FontSummary extends FontMetadata {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

export interface VersionSummary {
  id: string;
  label: string;
  createdAt: number;
  auto: boolean;
  preview: string | null;
}

export interface FontRecord extends FontSummary {
  doc: FontDoc;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface CompiledGlyph {
  char: string;
  /** final outline in glyph space (before spacing offset) */
  contours: Vec[][];
  bounds: Bounds | null;
  /** skeleton after width, wobble and slant, for display */
  skeleton: GlyphPath[];
  advance: number;
  /** x offset that applies spacing to the outline */
  dx: number;
}

export interface InkPoint {
  x: number;
  y: number;
  p?: number;
}

export interface FontNames {
  /** the family as typed (name ID 16, or 1 for regular/bold/italic) */
  family: string;
  /** the full style: "Regular", "Black Italic", or a custom one */
  style: string;
  weight: number;
  italic: boolean;
  /** name IDs 1 and 2: style-linked family and Regular / Bold / Italic / Bold Italic */
  legacyFamily: string;
  legacyStyle: string;
  /** set when the style isn't one of the four: name IDs 16 and 17 */
  typographic: boolean;
  bold: boolean;
  fullName: string;
  postScript: string;
  version: string;
  revision: number;
  vendor: string;
  fsType: number;
}

export interface ParamSpec {
  key: keyof Params;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
  hint?: string;
}

export interface MetricSpec {
  key: keyof Metrics;
  label: string;
  min: number;
  max: number;
}
