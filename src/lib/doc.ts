import { CHARSET } from "../constants/charset";
import { DEFAULT_METRICS, DEFAULT_PARAMS } from "../constants/defaults";
import type { FontDoc, Glyph, GlyphPath } from "../types/font";
import { hasTemplate } from "./template";

export function templateGlyph(): Glyph {
  return { mode: "template", source: "template", paths: [], lsb: 0, rsb: 0 };
}

export function customGlyph(paths: GlyphPath[], source: Glyph["source"], prev?: Glyph): Glyph {
  return { mode: "custom", source, paths, lsb: prev?.lsb ?? 0, rsb: prev?.rsb ?? 0 };
}

export function newDoc(name: string, start: "template" | "blank"): FontDoc {
  const glyphs: Record<string, Glyph> = {};
  for (const ch of CHARSET) {
    if (start === "template" && hasTemplate(ch)) glyphs[ch] = templateGlyph();
  }
  // umlauts follow their base letters even in a blank font
  if (start === "blank") for (const ch of "ÄÖÜäöü") glyphs[ch] = templateGlyph();
  return {
    v: 1,
    name,
    metrics: { ...DEFAULT_METRICS },
    params: { ...DEFAULT_PARAMS },
    glyphs,
    sample: "Handgloves",
  };
}

/** Repairs documents from older versions or partial saves. */
export function normalizeDoc(raw: unknown): FontDoc {
  const d = (raw ?? {}) as Partial<FontDoc>;
  return {
    v: 1,
    name: typeof d.name === "string" && d.name ? d.name : "Untitled",
    metrics: { ...DEFAULT_METRICS, ...(d.metrics ?? {}) },
    params: { ...DEFAULT_PARAMS, ...(d.params ?? {}) },
    glyphs: d.glyphs ?? {},
    sample: typeof d.sample === "string" ? d.sample : "Handgloves",
  };
}
