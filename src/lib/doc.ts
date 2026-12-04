import { CHARSET } from "../constants/charset";
import { DEFAULT_METRICS, DEFAULT_PARAMS } from "../constants/defaults";
import type { FontDoc, FontMetadata, Glyph, GlyphPath } from "../types/font";
import type { SavePayload } from "./api";
import { compileGlyph, textPreview } from "./compile";
import { pairKern } from "./kerning";
import { TEMPLATES, hasTemplate } from "./template";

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
  // accented letters follow their base letters, even in a font written by hand
  if (start === "blank") for (const ch of CHARSET) if (TEMPLATES[ch]?.ref) glyphs[ch] = templateGlyph();
  return {
    v: 2,
    name,
    metrics: { ...DEFAULT_METRICS },
    params: { ...DEFAULT_PARAMS },
    glyphs,
    sample: "Handgloves",
  };
}

/** Repairs documents from older versions or partial saves. */
export function normalizeDoc(raw: unknown): FontDoc {
  const d = (raw ?? {}) as Partial<FontDoc> & { v?: number };
  const glyphs = d.glyphs ?? {};
  return {
    v: 2,
    name: typeof d.name === "string" && d.name ? d.name : "Untitled",
    metrics: { ...DEFAULT_METRICS, ...(d.metrics ?? {}) },
    params: { ...DEFAULT_PARAMS, ...(d.params ?? {}) },
    glyphs: (d.v ?? 1) < 2 ? withVersion2Characters(glyphs) : glyphs,
    sample: typeof d.sample === "string" ? d.sample : "Handgloves",
    ...(validKerning(d.kerning) ? { kerning: d.kerning } : {}),
  };
}

function validKerning(value: unknown): value is Record<string, number> {
  return !!value && typeof value === "object" && !Array.isArray(value) && Object.values(value).every((v) => typeof v === "number" && Number.isFinite(v));
}

/** Characters that arrived with document version 2 (accents, punctuation, symbols). */
const ADDED_IN_V2 = new Set(CHARSET.filter((ch) => !"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,:;!?'\"-–()[]/\\&#%+=*_<>@$€ÄÖÜäöüß".includes(ch)));

/**
 * Fonts from version 1 get the new characters once: accented letters in every font (they follow
 * their base letters), new punctuation and symbols only where the font is built from the template.
 * Anything removed afterwards stays removed, because the document is then version 2.
 */
function withVersion2Characters(glyphs: Record<string, Glyph>): Record<string, Glyph> {
  const own = Object.entries(glyphs).filter(([ch]) => TEMPLATES[ch] && !TEMPLATES[ch].ref);
  const fromTemplate = own.length > 0 && own.filter(([, g]) => g.mode === "template").length * 2 > own.length;
  const added: Record<string, Glyph> = {};
  for (const ch of ADDED_IN_V2) {
    if (glyphs[ch] || !TEMPLATES[ch]) continue;
    if (TEMPLATES[ch].ref || fromTemplate) added[ch] = templateGlyph();
  }
  return Object.keys(added).length ? { ...glyphs, ...added } : glyphs;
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
  const { d: path, width } = textPreview(d, sample, pairKern);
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
