import { CHARSET } from "../constants/charset";
import { DEFAULT_METRICS, DEFAULT_PARAMS } from "../constants/defaults";
import type { FontDoc, FontMetadata, Glyph, GlyphPath } from "../types/font";
import type { SavePayload } from "./api";
import { compileGlyph, textPreview } from "./compile";
import { hasTemplate } from "./template";

export function templateGlyph(): Glyph {
  return { mode: "template", source: "template", paths: [], lsb: 0, rsb: 0 };
}

export function customGlyph(paths: GlyphPath[], source: Glyph["source"], prev?: Glyph): Glyph {
  return { mode: "custom", source, paths, lsb: prev?.lsb ?? 0, rsb: prev?.rsb ?? 0, ...(prev?.cornerRadius ? { cornerRadius: prev.cornerRadius } : {}) };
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

export function glyphCount(d: FontDoc) {
  let n = 0;
  for (const ch of Object.keys(d.glyphs)) {
    const g = compileGlyph(d, ch);
    if (g && g.contours.length) n++;
  }
  return n;
}

function previewOf(d: FontDoc) {
  const text = Array.from(d.name).filter((c) => c === " " || compileGlyph(d, c)?.contours.length).join("").trim();
  const sample = text.length >= 2 ? text.slice(0, 18) : "Aa Gg";
  const { d: path, width } = textPreview(d, sample);
  if (!path) return null;
  return JSON.stringify({ d: path, w: Math.round(width), t: d.metrics.ascender, b: d.metrics.descender });
}

const metadataByDoc = new WeakMap<FontDoc, FontMetadata>();

export function rememberFontMetadata(d: FontDoc, metadata: FontMetadata) {
  metadataByDoc.set(d, metadata);
}

export function fontMetadata(d: FontDoc): FontMetadata {
  let metadata = metadataByDoc.get(d);
  if (!metadata) {
    metadata = { preview: previewOf(d), glyphCount: glyphCount(d) };
    rememberFontMetadata(d, metadata);
  }
  return metadata;
}

export function payloadOf(d: FontDoc): SavePayload {
  return { name: d.name, doc: d, ...fontMetadata(d) };
}
