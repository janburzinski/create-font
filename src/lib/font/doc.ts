import { CHARSET } from "../../constants/charset";
import { DEFAULT_METRICS, DEFAULT_PARAMS } from "../../constants/defaults";
import type { FontDoc, FontMetadata, Glyph, GlyphPath, FontInfo, PathNode } from "../../types/font";
import { compileGlyph, textPreview } from "../glyphs/compile";
import { pairKern } from "../glyphs/kerning";
import { TEMPLATES, hasTemplate } from "../glyphs/template";
import type { SavePayload } from "../../types/api";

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
    v: 3,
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
  const glyphs = validGlyphs(d.glyphs);
  return {
    v: 3,
    name: typeof d.name === "string" && d.name ? d.name : "Untitled",
    metrics: { ...DEFAULT_METRICS, ...(d.metrics ?? {}) },
    params: { ...DEFAULT_PARAMS, ...(d.params ?? {}) },
    glyphs: (d.v ?? 1) < 2 ? withNewCharacters(withNewCharacters(glyphs, ADDED_IN_V2), ADDED_IN_V3) : (d.v ?? 1) < 3 ? withNewCharacters(glyphs, ADDED_IN_V3) : glyphs,
    sample: typeof d.sample === "string" ? d.sample : "Handgloves",
    ...(validKerning(d.kerning) ? { kerning: d.kerning } : {}),
    ...(cleanInfo(d.info) ? { info: cleanInfo(d.info)! } : {}),
  };
}

const finite = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const okNode = (n: unknown) => !!n && typeof n === "object" && finite((n as PathNode).x) && finite((n as PathNode).y);
const okPath = (p: unknown) => !!p && typeof p === "object" && Array.isArray((p as GlyphPath).nodes) && (p as GlyphPath).nodes.every(okNode);

/** Drops glyphs a damaged save or draft would otherwise crash every view on: one character keys, and paths of finite points. */
function validGlyphs(raw: unknown): Record<string, Glyph> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, Glyph> = {};
  for (const [ch, g] of Object.entries(raw as Record<string, Glyph>)) {
    if (Array.from(ch).length !== 1 || !g || typeof g !== "object" || !Array.isArray(g.paths) || !g.paths.every(okPath)) continue;
    out[ch] = { ...g, lsb: finite(g.lsb) ? g.lsb : 0, rsb: finite(g.rsb) ? g.rsb : 0 };
  }
  return out;
}

const INFO_TEXT = ["family", "style", "version", "designer", "designerUrl", "manufacturer", "vendorUrl", "vendorId", "copyright", "trademark", "license", "licenseUrl", "description"] as const;
const EMBEDDINGS = ["installable", "editable", "preview", "restricted"];

/** Only the known fields, with the right types: font info comes from storage and from agents. */
export function cleanInfo(raw: unknown): FontInfo | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const info: FontInfo = {};
  for (const key of INFO_TEXT) if (typeof r[key] === "string" && r[key]) info[key] = (r[key] as string).slice(0, key === "license" ? 4000 : 400);
  if (typeof r.weight === "number" && r.weight >= 100 && r.weight <= 900 && r.weight % 100 === 0) info.weight = r.weight;
  if (typeof r.italic === "boolean") info.italic = r.italic;
  if (typeof r.embedding === "string" && EMBEDDINGS.includes(r.embedding)) info.embedding = r.embedding as FontInfo["embedding"];
  return Object.keys(info).length ? info : null;
}

function validKerning(value: unknown): value is Record<string, number> {
  return !!value && typeof value === "object" && !Array.isArray(value) && Object.values(value).every((v) => typeof v === "number" && Number.isFinite(v));
}

/** Characters that arrived with document version 3 (symbols, Icelandic, Latvian and Lithuanian letters). */
const ADDED_IN_V3 = new Set("§¶™†‡‰−ªº¹²³¼½¾µ¬¦ƒ´¨¯¸ˆ˜ðþÐÞģķļņųĢĶĻŅŲ");
/** Characters that arrived with document version 2 (accents, punctuation, symbols). */
const ADDED_IN_V2 = new Set(CHARSET.filter((ch) => !ADDED_IN_V3.has(ch) && !"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,:;!?'\"-–()[]/\\&#%+=*_<>@$€ÄÖÜäöüß".includes(ch)));

/**
 * Older fonts get the characters added since, once: accented letters in every font (they follow
 * their base letters), new punctuation and symbols only where the font is built from the template.
 * Anything removed afterwards stays removed, because the document then has the new version.
 */
function withNewCharacters(glyphs: Record<string, Glyph>, added: Set<string>): Record<string, Glyph> {
  const own = Object.entries(glyphs).filter(([ch]) => TEMPLATES[ch] && !TEMPLATES[ch].ref);
  const fromTemplate = own.length > 0 && own.filter(([, g]) => g.mode === "template").length * 2 > own.length;
  const extra: Record<string, Glyph> = {};
  for (const ch of added) {
    if (glyphs[ch] || !TEMPLATES[ch]) continue;
    if (TEMPLATES[ch].ref || fromTemplate) extra[ch] = templateGlyph();
  }
  return Object.keys(extra).length ? { ...glyphs, ...extra } : glyphs;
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
  const inked = (c: string) => !!compileGlyph(d, c)?.contours.length;
  // the name, or the sample, if every letter of it is drawn; else the letters there are (a font still being drawn)
  const whole = [d.name, d.sample ?? ""].map((t) => t.trim().slice(0, 18)).find((t) => Array.from(t).filter((c) => c !== " ").length >= 2 && Array.from(t).every((c) => c === " " || inked(c)));
  const drawn = () => CHARSET.filter((c) => /\p{L}/u.test(c) && (!TEMPLATES[c]?.ref || d.glyphs[c]?.mode === "custom") && inked(c)).slice(0, 14).join("");
  const fallback = () => { const s = drawn(); return s.length >= 2 ? s : "Aa Gg"; };
  const sample = whole ?? fallback();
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
