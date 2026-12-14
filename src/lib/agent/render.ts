import type { FontDoc, Metrics, Vec } from "../../types/font";
import type { OpResult } from "../../types/agent";
import { compileGlyph, layoutText } from "../glyphs/compile";
import { pairKern } from "../glyphs/kerning";
import { newDoc, normalizeDoc } from "../font/doc";
import { Raster, base64, rgb, rgba, type Rgba } from "./raster";

/** Pictures for agents: text set in the font, and letters with their skeletons. Pure, so the server can draw them too. */

const INK = {
  dark: { bg: rgb("#111111"), ink: rgba("#f2f2f2"), soft: rgba("#f2f2f2", 0.78), guide: rgba("#6e8cff", 0.55), label: rgba("#96aaff", 0.95), skel: rgba("#5b7cff"), node: rgba("#ffffff") },
  paper: { bg: rgb("#fbfaf7"), ink: rgba("#141414"), soft: rgba("#141414", 0.72), guide: rgba("#3c5adc", 0.45), label: rgba("#2846c8", 0.95), skel: rgba("#2f55e0"), node: rgba("#141414") },
};
type Colors = typeof INK.dark;

// labels are written in create's own built-in letters, drawn thin
let labelFont: FontDoc | undefined;
const labelGlyphs = new Map<string, ReturnType<typeof compileGlyph>>();
function labelGlyph(c: string) {
  labelFont ??= (() => { const d = normalizeDoc(newDoc("labels", "template")); d.params = { ...d.params, weight: 62, contrast: 0, spacing: 30, slant: 0, wobble: 0 }; return d; })();
  if (!labelGlyphs.has(c)) labelGlyphs.set(c, compileGlyph(labelFont, c));
  return labelGlyphs.get(c);
}

/** Writes a label with its baseline at y; size is the cap height in pixels. Returns the width. */
function label(r: Raster, text: string, x: number, y: number, cap: number, color: Rgba) {
  const s = cap / 700;
  let pen = x;
  for (const c of text) {
    const g = labelGlyph(c);
    if (!g) { pen += 300 * s; continue; }
    if (g.contours.length) r.fill(g.contours.map((ct) => ct.map(([px, py]) => [pen + (px + g.dx) * s, y - py * s] as const)), color);
    pen += g.advance * s;
  }
  return pen - x;
}

const place = (contours: Vec[][], ox: number, oy: number, s: number) => contours.map((c) => c.map(([x, y]) => [ox + x * s, oy - y * s] as const));

function guides(r: Raster, m: Metrics, oy: number, s: number, x0: number, x1: number, colors: Colors, labels: boolean) {
  const lines: [string, number][] = [["ascender", m.ascender], ["cap height", m.capHeight], ["x-height", m.xHeight], ["baseline", 0], ["descender", m.descender]];
  for (const [name, y] of lines) {
    const py = Math.round(oy - y * s);
    r.fillRect(x0, py, x1 - x0, 1, colors.guide);
    // ascender and baseline labels sit above their line, the rest below, so close lines don't collide
    if (labels) label(r, `${name} ${y}`, x0 + 6, name === "ascender" || name === "baseline" || name === "descender" ? py - 4 : py + 11, 7, colors.label);
  }
}

const fail = (message: string): never => { throw new Error(message); };

export async function renderText(d: FontDoc, args: { text?: string; size?: number; background?: string; guides?: boolean }): Promise<OpResult> {
  const text = (args.text ?? d.sample ?? "Handgloves").normalize("NFC");
  const size = Math.max(12, Math.min(400, Number(args.size ?? 96)));
  const colors = INK[args.background === "paper" ? "paper" : "dark"];
  const showGuides = args.guides === true;
  const m = d.metrics;
  const lines = text.split("\n").slice(0, 20);
  const laid = lines.map((line) => layoutText(d, line, pairKern));
  const widest = Math.max(1, ...laid.map((l) => l.width));
  // lines are as tall as the metrics, or as the ink when accents or tails reach further
  let inkTop = m.ascender, inkBottom = m.descender;
  for (const l of laid) for (const it of l.items) if (it.glyph?.bounds) { inkTop = Math.max(inkTop, it.glyph.bounds.maxY); inkBottom = Math.min(inkBottom, it.glyph.bounds.minY); }
  const lineHeight = (inkTop - inkBottom) * 1.08;
  const pad = 32, left = showGuides ? 132 : pad;
  let s = size / m.upm;
  if (widest * s + left + pad > 2000) s = (2000 - left - pad) / widest;
  const width = Math.ceil(widest * s + left + pad);
  const height = Math.ceil(lines.length * lineHeight * s + pad * 2);
  if (width * height > 2000 * 2000) fail("That render would be too large; use fewer lines or a smaller size");
  const r = new Raster(width, height, colors.bg);
  const missing = new Set<string>();
  laid.forEach((l, row) => {
    const oy = pad + (row * lineHeight + inkTop + (lineHeight - (inkTop - inkBottom)) / 2) * s;
    if (showGuides) guides(r, m, oy, s, 0, width, colors, row === 0);
    for (const it of l.items) {
      if (!it.glyph) { if (it.char !== " ") missing.add(it.char); continue; }
      if (it.glyph.contours.length) r.fill(place(it.glyph.contours, left + (it.x + it.glyph.dx) * s, oy, s), colors.ink);
    }
  });
  return {
    summary: `Rendered ${lines.length} line${lines.length === 1 ? "" : "s"} at ${Math.round(s * m.upm)}px.` + (missing.size ? ` Not in the font (drawn as gaps): ${[...missing].join(" ")}` : ""),
    images: [{ data: base64(await r.png()), mimeType: "image/png" }],
  };
}

function bezier(a: { x: number; y: number; ho?: Vec }, b: { x: number; y: number; hi?: Vec }): Vec[] {
  if (!a.ho && !b.hi) return [[b.x, b.y]];
  const p1: Vec = [a.x + (a.ho?.[0] ?? 0), a.y + (a.ho?.[1] ?? 0)], p2: Vec = [b.x + (b.hi?.[0] ?? 0), b.y + (b.hi?.[1] ?? 0)];
  const out: Vec[] = [];
  for (let i = 1; i <= 16; i++) {
    const t = i / 16, u = 1 - t;
    out.push([u * u * u * a.x + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * b.x, u * u * u * a.y + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * b.y]);
  }
  return out;
}

export async function renderGlyphs(d: FontDoc, list: string[], args: { skeleton?: boolean; background?: string }): Promise<OpResult> {
  const colors = INK[args.background === "paper" ? "paper" : "dark"];
  const overlay = args.skeleton !== false;
  const m = d.metrics;
  const cellH = 300, top = m.ascender + 140, bottom = m.descender - 60, s = cellH / (top - bottom);
  const cells = list.slice(0, 24).map((c) => ({ c, g: compileGlyph(d, c) }));
  const widths = cells.map(({ g }) => Math.max(140, ((g?.advance ?? 500) + 160) * s));
  const perRow = 6;
  const rows: number[][] = [];
  for (let i = 0; i < cells.length; i += perRow) rows.push(widths.slice(i, i + perRow));
  const width = Math.ceil(Math.max(...rows.map((row) => row.reduce((a, b) => a + b, 0))));
  const r = new Raster(width, rows.length * (cellH + 28), colors.bg);
  cells.forEach(({ c, g }, i) => {
    const row = Math.floor(i / perRow), col = i % perRow;
    const x0 = rows[row].slice(0, col).reduce((a, b) => a + b, 0), y0 = row * (cellH + 28), w = widths[i];
    const oy = y0 + top * s, ox = x0 + 80 * s;
    r.clip(x0, y0, w, cellH + 28);
    guides(r, m, oy, s, x0, x0 + w, colors, false);
    for (const x of [ox, ox + (g?.advance ?? 0) * s]) for (let y = y0; y < y0 + cellH; y += 7) r.fillRect(Math.round(x), y, 1, 3, colors.guide);
    if (g?.contours.length) {
      r.fill(place(g.contours, ox + g.dx * s, oy, s), overlay ? colors.soft : colors.ink);
      if (overlay) {
        const X = (v: number) => ox + (v + g.dx) * s, Y = (v: number) => oy - v * s;
        for (const p of g.skeleton) {
          const n = p.nodes;
          if (!n.length) continue;
          const pts: Vec[] = [[n[0].x, n[0].y]];
          for (let k = 1; k < n.length; k++) pts.push(...bezier(n[k - 1], n[k]));
          if (p.closed && n.length > 1) pts.push(...bezier(n[n.length - 1], n[0]));
          r.stroke(pts.map(([x, y]) => [X(x), Y(y)] as const), 1.5, colors.skel);
          for (const node of n) r.fillRect(X(node.x) - 2.5, Y(node.y) - 2.5, 5, 5, colors.node);
        }
      }
    }
    label(r, `${c}  U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}  ${g ? `adv ${g.advance}` : "missing"}`, x0 + 8, y0 + cellH + 18, 8, colors.label);
    r.clip();
  });
  return {
    summary: `Drew ${cells.length} glyph${cells.length === 1 ? "" : "s"}${overlay ? " with skeleton (blue) and nodes" : ""}. Blue lines: ascender, cap height, x-height, baseline, descender; dashed: advance box.`,
    images: [{ data: base64(await r.png()), mimeType: "image/png" }],
  };
}
