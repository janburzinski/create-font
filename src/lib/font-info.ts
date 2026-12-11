import type { FontDoc, FontInfo } from "../types/font";

export const WEIGHT_NAMES: Record<number, string> = {
  100: "Thin", 200: "ExtraLight", 300: "Light", 400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold", 800: "ExtraBold", 900: "Black",
};

export const EMBEDDING = { installable: 0, restricted: 2, preview: 4, editable: 8 } as const;

/** Licenses offered in Font info; the URL goes into the font with the text. */
export const LICENSES = {
  ofl: { label: "SIL Open Font License 1.1", text: "This Font Software is licensed under the SIL Open Font License, Version 1.1. This license is available with a FAQ at: https://openfontlicense.org", url: "https://openfontlicense.org" },
  cc0: { label: "CC0 (public domain)", text: "To the extent possible under law, the author has waived all copyright and related rights to this font (CC0 1.0).", url: "https://creativecommons.org/publicdomain/zero/1.0/" },
} as const;

/** The weight class the pen's weight looks like (100–900). */
export const autoWeight = (doc: FontDoc) => Math.round(Math.max(100, Math.min(900, 100 + (doc.params.weight - 10) * 4.2)) / 100) * 100;
export const autoItalic = (doc: FontDoc) => doc.params.slant > 0.5;

// by code points, so a cut never splits an emoji into half a surrogate pair
const clean = (s: string | undefined, max = 200) => Array.from((s ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim()).slice(0, max).join("");

/** Plain ASCII for PostScript names: accents dropped, ß to ss and so on, anything else removed. */
export function ascii(s: string) {
  const special: Record<string, string> = { "ß": "ss", "ẞ": "SS", "æ": "ae", "Æ": "AE", "œ": "oe", "Œ": "OE", "ø": "o", "Ø": "O", "ł": "l", "Ł": "L", "đ": "d", "Đ": "D", "ð": "d", "Ð": "D", "þ": "th", "Þ": "Th", "ı": "i" };
  return s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x00-\x7f]/g, (c) => special[c] ?? "");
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

/** Everything the font file says about itself, from the font's info with sensible defaults. */
export function fontNames(doc: FontDoc, familyOverride?: string): FontNames {
  const info: FontInfo = doc.info ?? {};
  const family = clean(familyOverride ?? (info.family || doc.name), 63) || "Untitled";
  const weight = info.weight && WEIGHT_NAMES[info.weight] ? info.weight : autoWeight(doc);
  const italic = info.italic ?? autoItalic(doc);
  const weightName = WEIGHT_NAMES[weight];
  const style = clean(info.style, 63) || (weightName === "Regular" ? (italic ? "Italic" : "Regular") : weightName + (italic ? " Italic" : ""));
  const custom = !!clean(info.style);
  const ribbi = !custom && (weight === 400 || weight === 700);
  const bold = ribbi && weight === 700;
  const legacyStyle = ribbi ? (bold ? (italic ? "Bold Italic" : "Bold") : italic ? "Italic" : "Regular") : italic ? "Italic" : "Regular";
  const legacyFamily = ribbi ? family : `${family} ${style.replace(/\s*Italic$/, "")}`.trim();
  const psFamily = ascii(family).replace(/[^A-Za-z0-9]/g, "") || "Untitled";
  const psStyle = ascii(style).replace(/[^A-Za-z0-9]/g, "") || "Regular";
  const postScript = `${psFamily.slice(0, 62 - psStyle.length)}-${psStyle}`.slice(0, 63);
  const versionText = /^\d{1,3}(\.\d{1,3})?$/.test(info.version ?? "") ? info.version! : "1.000";
  const revision = Math.round(Number(versionText) * 1000) / 1000;
  const version = revision.toFixed(3);
  const vendor = (ascii(info.vendorId ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase() || "NONE").slice(0, 4).padEnd(4, " ");
  return {
    family, style, weight, italic, legacyFamily, legacyStyle, typographic: !ribbi, bold,
    fullName: `${family} ${style}`, postScript, version, revision, vendor,
    fsType: EMBEDDING[info.embedding ?? "installable"] ?? 0,
  };
}

/** The name records, by ID, that the font's name table holds (empty ones are left out). */
export function nameRecords(doc: FontDoc, names: FontNames): Map<number, string> {
  const info = doc.info ?? {};
  const license = info.license ? clean(info.license, 4000) : "";
  const r = new Map<number, string>();
  const put = (id: number, value: string | undefined) => { const v = clean(value, 4000); if (v) r.set(id, v); };
  put(0, info.copyright);
  put(1, names.legacyFamily);
  put(2, names.legacyStyle);
  put(3, `${names.version};${names.vendor.trim()};${names.postScript}`);
  put(4, names.fullName);
  put(5, `Version ${names.version}`);
  put(6, names.postScript);
  put(7, info.trademark);
  put(8, info.manufacturer);
  put(9, info.designer);
  put(10, info.description || "Made with create");
  put(11, info.vendorUrl);
  put(12, info.designerUrl);
  put(13, license);
  put(14, info.licenseUrl);
  if (names.typographic) {
    put(16, names.family);
    put(17, names.style);
  }
  return r;
}
