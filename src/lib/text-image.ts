import type { FontDoc } from "../types/font";
import { layoutText } from "./compile";
import { pairKern } from "./kerning";
import { fontNames } from "./font-info";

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

const f = (v: number) => String(Math.round(v * 100) / 100);
/** Text for an XML title: markup escaped, and characters XML can't hold (pasted control characters) replaced. */
const escape = (s: string) => s
  .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "\uFFFD")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Width of a run in CSS pixels, with the font's kerning and the tracking after each letter. */
function runWidth(doc: FontDoc, text: string, scale: number, track: number) {
  return layoutText(doc, text, pairKern).width * scale + Array.from(text).length * track;
}

/** Breaks one paragraph the way a text box does: at spaces, and inside a word only when it can't fit on a line alone. */
function wrap(doc: FontDoc, paragraph: string, maxWidth: number | undefined, scale: number, track: number): string[] {
  if (!maxWidth || !paragraph) return [paragraph];
  const lines: string[] = [];
  let line = "";
  for (const token of paragraph.match(/\s*\S+\s*/g) ?? [paragraph]) {
    const candidate = line + token;
    if (!line || runWidth(doc, candidate.trimEnd(), scale, track) <= maxWidth) {
      line = candidate;
      continue;
    }
    lines.push(line);
    line = token.trimStart();
  }
  // words longer than the line break between letters
  const out: string[] = [];
  for (const l of [...lines, line]) {
    if (runWidth(doc, l.trimEnd(), scale, track) <= maxWidth) { out.push(l); continue; }
    let part = "";
    for (const ch of Array.from(l)) {
      if (part && runWidth(doc, part + ch, scale, track) > maxWidth) { out.push(part); part = ""; }
      part += ch;
    }
    out.push(part);
  }
  return out;
}

/** The text set in the font as vector outlines, laid out like the text box it came from. */
export function textImage(doc: FontDoc, text: string, o: TextImageOptions): TextImage {
  const scale = o.size / 1000;
  const track = (o.tracking ?? 0) * o.size;
  const lineHeight = o.size * o.leading;
  const { ascender, descender } = doc.metrics;
  // like CSS: the glyphs' ascender-to-descender box sits centred in each line
  const baseline = (lineHeight - (ascender - descender) * scale) / 2 + ascender * scale;
  const pad = Math.round(o.size * 0.4);
  const lines = text.replace(/\r/g, "").split("\n").flatMap((p) => wrap(doc, p, o.maxWidth, scale, track));
  let d = "";
  let widest = 0;
  const missing = new Set<string>();
  lines.forEach((line, row) => {
    const top = pad + row * lineHeight + baseline;
    const { items } = layoutText(doc, line, pairKern);
    items.forEach(({ glyph, x, char }, i) => {
      if (!glyph) {
        if (char.trim()) missing.add(char);
        return;
      }
      const left = pad + (x + glyph.dx) * scale + i * track;
      for (const contour of glyph.contours) {
        if (!contour.length) continue;
        d += contour.map(([px, py], j) => (j ? "L" : "M") + f(left + px * scale) + " " + f(top - py * scale)).join("") + "Z";
      }
    });
    widest = Math.max(widest, runWidth(doc, line.trimEnd(), scale, track));
  });
  const width = Math.ceil(Math.max(o.maxWidth ? Math.min(widest, o.maxWidth) : widest, o.size) + pad * 2);
  const height = Math.ceil(lines.length * lineHeight + pad * 2);
  const title = escape(`${fontNames(doc).family}: ${text.slice(0, 200)}`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><title>${title}</title>`
    + (o.background ? `<rect width="100%" height="100%" fill="${o.background}"/>` : "")
    + `<path fill="${o.ink}" d="${d}"/></svg>`;
  return { svg, width, height, missing: [...missing] };
}

/** A PNG of the image at twice its size, or less if it would be too big for a canvas. */
export async function textPng(image: TextImage): Promise<Blob> {
  const scale = Math.min(2, Math.sqrt(16_000_000 / (image.width * image.height)));
  const url = URL.createObjectURL(new Blob([image.svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG failed"))), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** File name from the font and the first words: GuestSans-Regular-sphinx-of-black.png (-transparent.png without a background) */
export function imageName(doc: FontDoc, text: string, ext: "svg" | "png", suffix = "") {
  const words = text.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().toLowerCase().split(/\s+/).slice(0, 4).join("-").slice(0, 40);
  return `${fontNames(doc).postScript}${words ? "-" + words : ""}${suffix}.${ext}`;
}

function save(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/** Saves the image; returns the characters it had to leave out. */
export async function downloadTextImage(doc: FontDoc, text: string, format: "svg" | "png", o: TextImageOptions): Promise<string[]> {
  const image = textImage(doc, text, o);
  if (format === "svg") save(new Blob([image.svg], { type: "image/svg+xml" }), imageName(doc, text, "svg"));
  else save(await textPng(image), imageName(doc, text, "png", o.background ? "" : "-transparent"));
  return image.missing;
}