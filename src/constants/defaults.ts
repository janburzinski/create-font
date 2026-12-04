import type { Metrics, Params } from "../types/font";

export const DEFAULT_METRICS: Metrics = {
  upm: 1000,
  ascender: 760,
  capHeight: 700,
  xHeight: 500,
  descender: -230,
};

export const DEFAULT_PARAMS: Params = {
  weight: 84,
  contrast: 0,
  penAngle: 30,
  pressure: 0.6,
  width: 1,
  slant: 0,
  roundness: 0.5,
  wobble: 0,
  overshoot: 10,
  spacing: 46,
  wordSpace: 260,
  kerning: 1,
  cap: "round",
  join: "round",
};

export interface ParamSpec {
  key: keyof Params;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
  hint?: string;
}

export const STROKE_SPECS: ParamSpec[] = [
  { key: "weight", label: "Weight", min: 8, max: 240, step: 1, hint: "Pen width in font units" },
  { key: "contrast", label: "Contrast", min: 0, max: 1, step: 0.01, hint: "Thick and thin, like a broad nib" },
  { key: "penAngle", label: "Pen angle", min: -90, max: 90, step: 1, unit: "°" },
  { key: "pressure", label: "Pressure", min: 0, max: 1, step: 0.01, hint: "How much pen pressure changes the width" },
];

export const SHAPE_SPECS: ParamSpec[] = [
  { key: "width", label: "Width", min: 0.5, max: 1.7, step: 0.01, unit: "×" },
  { key: "slant", label: "Slant", min: -20, max: 30, step: 0.5, unit: "°" },
  { key: "roundness", label: "Roundness", min: 0, max: 1, step: 0.01 },
  { key: "wobble", label: "Wobble", min: 0, max: 40, step: 0.5 },
];

export const SPACING_SPECS: ParamSpec[] = [
  { key: "spacing", label: "Spacing", min: -20, max: 200, step: 1 },
  { key: "wordSpace", label: "Word space", min: 80, max: 600, step: 1 },
  { key: "overshoot", label: "Overshoot", min: 0, max: 40, step: 1 },
  { key: "kerning", label: "Kerning", min: 0, max: 1.5, step: 0.05, unit: "×", hint: "How strongly pairs like AV and To move together to even out the space" },
];

export interface MetricSpec {
  key: keyof Metrics;
  label: string;
  min: number;
  max: number;
}

export const METRIC_SPECS: MetricSpec[] = [
  { key: "ascender", label: "Ascender", min: 500, max: 1000 },
  { key: "capHeight", label: "Cap height", min: 400, max: 900 },
  { key: "xHeight", label: "x-height", min: 250, max: 700 },
  { key: "descender", label: "Descender", min: -450, max: -80 },
];

export const PRESETS: { name: string; params: Partial<Params> }[] = [
  { name: "Geometric", params: { weight: 84, contrast: 0, width: 1, slant: 0, roundness: 0.5, wobble: 0, cap: "round", join: "round" } },
  { name: "Hairline", params: { weight: 14, contrast: 0, width: 1.05, slant: 0, roundness: 0.5, wobble: 0, cap: "flat", join: "miter", spacing: 60 } },
  { name: "Black", params: { weight: 160, contrast: 0, width: 1.15, slant: 0, roundness: 0.62, wobble: 0, cap: "flat", join: "miter", spacing: 30 } },
  { name: "Broad nib", params: { weight: 120, contrast: 0.85, penAngle: 32, width: 0.95, slant: 6, roundness: 0.45, wobble: 0, cap: "flat", join: "round" } },
  { name: "Squarish", params: { weight: 96, contrast: 0, width: 1.1, slant: 0, roundness: 0.95, wobble: 0, cap: "flat", join: "miter" } },
  { name: "Marker", params: { weight: 110, contrast: 0.2, penAngle: 10, width: 0.92, slant: 8, roundness: 0.42, wobble: 14, cap: "round", join: "round" } },
];
