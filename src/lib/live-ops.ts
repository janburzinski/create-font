import { createEffect, createRoot } from "solid-js";
import type { FontDoc, Glyph, GlyphPath, Metrics, Params, Vec } from "../types/font";
import type { View } from "../types/ui";
import { ACCENTED_LOWER, ACCENTED_UPPER, CHARSET, CHARSET_GROUPS } from "../constants/charset";
import { METRIC_SPECS, PRESETS, SHAPE_SPECS, SPACING_SPECS, STROKE_SPECS } from "../constants/defaults";
import { api } from "./api";
import { userEmail } from "./auth";
import { compileGlyph, editablePaths, layoutText } from "./compile";
import { customGlyph, newDoc, templateGlyph } from "./doc";
import { kernClass, pairKern, pairKey } from "./kerning";
import { payloadInBackground } from "./live-font";
import { navigate, route } from "./router";
import { parsePathData, pathToData } from "./svg-path";
import { TEMPLATES } from "./template";
import * as store from "./store";
import { setSelectedChar, selectedChar } from "./ui-state";

/** What a tool sends back: data for the agent, and optionally pictures or files. */
export interface OpResult {
  summary?: string;
  data?: unknown;
  images?: { data: string; mimeType: string }[];
  files?: { name: string; mimeType: string; data: string }[];
}

type Args = Record<string, unknown>;
const VIEWS: View[] = ["design", "glyphs", "write", "test"];
const PARAM_SPECS = [...STROKE_SPECS, ...SHAPE_SPECS, ...SPACING_SPECS];
const CHOICES: Partial<Record<keyof Params, string[]>> = { cap: ["round", "flat", "square"], join: ["round", "miter", "bevel"] };

// ---- small helpers ------------------------------------------------------------------

function fail(message: string): never {
  throw new Error(message);
}

const str = (v: unknown, name: string, required = false): string | undefined => {
  if (v === undefined || v === null || v === "") return required ? fail(`${name} is required`) : undefined;
  if (typeof v !== "string") fail(`${name} must be a string`);
  return v;
};

const oneChar = (v: unknown, name = "char") => {
  const s = str(v, name, true)!;
  if (Array.from(s).length !== 1) fail(`${name} must be exactly one character, got "${s}"`);
  return s;
};

const chars = (v: unknown, name = "chars"): string[] => {
  if (typeof v === "string") return [...new Set(Array.from(v).filter((c) => !/\s/.test(c)))];
  if (Array.isArray(v)) return [...new Set(v.map((c, i) => oneChar(c, `${name}[${i}]`)))];
  return fail(`${name} must be a string of characters or an array of single characters`);
};

/** Waits until the editor reaches a state, without depending on animation frames (background tabs have none). */
function until<T>(read: () => T | null | undefined | false, ms = 20000, what = "the editor"): Promise<T> {
  return new Promise((resolve, reject) =>
    createRoot((dispose) => {
      const timer = setTimeout(() => { dispose(); reject(new Error(`Timed out waiting for ${what}`)); }, ms);
      createEffect(() => {
        const value = read();
        if (value) { clearTimeout(timer); queueMicrotask(dispose); resolve(value); }
      });
    }),
  );
}

const currentView = (): View => { const r = route(); return r.name === "font" ? r.view : "design"; };

/** The font a tool works on: the one passed (opened in the editor if needed) or the one open now. */
async function font(args: Args): Promise<{ id: string; doc: () => FontDoc }> {
  const wanted = str(args.fontId, "fontId");
  if (wanted && wanted !== store.fontId()) {
    navigate({ name: "font", id: wanted, view: currentView() });
    await until(() => (store.loadError() ? fail(`Couldn't open font ${wanted}: ${store.loadError()}`) : store.fontId() === wanted && store.doc()), 20000, "the font to open");
  }
  const id = store.fontId();
  if (!id || !store.doc()) fail("No font is open in the editor. Pass fontId (see list_fonts) or call open_font first.");
  return { id, doc: () => store.doc()! };
}

function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function png(canvas: OffscreenCanvas) {
  const blob = await canvas.convertToBlob({ type: "image/png" });
  return { data: base64(new Uint8Array(await blob.arrayBuffer())), mimeType: "image/png" };
}

const status = (d: FontDoc, c: string) => {
  const g = d.glyphs[c];
  if (!g) return "missing";
  if (g.mode === "template") return TEMPLATES[c]?.ref ? "composite" : "template";
  return g.source === "hand" ? "handwritten" : "edited";
};

function glyphSummary(d: FontDoc) {
  const groups = CHARSET_GROUPS.map((g) => {
    const list = g.chars as readonly string[];
    const by: Record<string, string[]> = {};
    for (const c of list) (by[status(d, c)] ??= []).push(c);
    return { group: g.label, total: list.length, ...Object.fromEntries(Object.entries(by).map(([k, v]) => [k, k === "template" || k === "composite" ? v.length : v.join("")])) };
  });
  const extra = Object.keys(d.glyphs).filter((c) => !CHARSET.includes(c));
  return { groups, extraCharacters: extra.join("") || undefined };
}

function fontInfo(id: string, d: FontDoc) {
  const preset = PRESETS.find((p) => Object.entries(p.params).every(([k, v]) => d.params[k as keyof Params] === v))?.name ?? null;
  return {
    id,
    name: d.name,
    preset,
    metrics: d.metrics,
    params: d.params,
    sample: d.sample,
    kerning: { strength: d.params.kerning, adjustments: d.kerning ?? {} },
    glyphs: glyphSummary(d),
    saveState: store.saveState(),
  };
}

// ---- rendering ------------------------------------------------------------------------

const INK = { dark: { bg: "#111111", ink: "#f2f2f2", guide: "rgba(110,140,255,0.55)", label: "rgba(150,170,255,0.9)", skel: "#5b7cff", node: "#ffffff" }, paper: { bg: "#fbfaf7", ink: "#141414", guide: "rgba(60,90,220,0.45)", label: "rgba(40,70,200,0.9)", skel: "#2f55e0", node: "#141414" } };

function contourPath(contours: Vec[][], ox: number, oy: number, s: number) {
  const p = new Path2D();
  for (const c of contours) {
    if (!c.length) continue;
    p.moveTo(ox + c[0][0] * s, oy - c[0][1] * s);
    for (let i = 1; i < c.length; i++) p.lineTo(ox + c[i][0] * s, oy - c[i][1] * s);
    p.closePath();
  }
  return p;
}

function guides(ctx: OffscreenCanvasRenderingContext2D, m: Metrics, oy: number, s: number, width: number, colors: typeof INK.dark, labels: boolean) {
  const lines: [string, number][] = [["ascender", m.ascender], ["cap height", m.capHeight], ["x-height", m.xHeight], ["baseline", 0], ["descender", m.descender]];
  ctx.lineWidth = 1;
  ctx.font = "11px ui-monospace, Menlo, monospace";
  for (const [name, y] of lines) {
    const py = Math.round(oy - y * s) + 0.5;
    ctx.strokeStyle = colors.guide;
    ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(width, py); ctx.stroke();
    if (labels) { ctx.fillStyle = colors.label; ctx.fillText(`${name} ${y}`, 6, py + (name === "ascender" ? -3 : name === "cap height" ? 12 : -3)); }
  }
}

async function renderText(d: FontDoc, args: Args): Promise<OpResult> {
  const text = str(args.text, "text") ?? d.sample ?? "Handgloves";
  const size = Math.max(12, Math.min(400, Number(args.size ?? 96)));
  const colors = INK[args.background === "paper" ? "paper" : "dark"];
  const showGuides = args.guides === true;
  const m = d.metrics;
  const lines = text.split("\n").slice(0, 20);
  const laid = lines.map((line) => layoutText(d, line, pairKern));
  const widest = Math.max(1, ...laid.map((l) => l.width));
  const lineHeight = (m.ascender - m.descender) * 1.15;
  const pad = 32, left = showGuides ? 132 : pad;
  let s = size / m.upm;
  if (widest * s + left + pad > 2000) s = (2000 - left - pad) / widest;
  const width = Math.ceil(widest * s + left + pad);
  const height = Math.ceil(lines.length * lineHeight * s + pad * 2);
  if (width * height > 2000 * 2000) fail("That render would be too large; use fewer lines or a smaller size");
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, width, height);
  const missing = new Set<string>();
  laid.forEach((l, row) => {
    const oy = pad + (row * lineHeight + m.ascender + (lineHeight - (m.ascender - m.descender)) / 2) * s;
    if (showGuides) guides(ctx, m, oy, s, width, colors, row === 0);
    ctx.fillStyle = colors.ink;
    for (const it of l.items) {
      if (!it.glyph) { if (it.char !== " ") missing.add(it.char); continue; }
      ctx.fill(contourPath(it.glyph.contours, left + (it.x + it.glyph.dx) * s, oy, s), "nonzero");
    }
  });
  return {
    summary: `Rendered ${lines.length} line${lines.length === 1 ? "" : "s"} at ${Math.round(s * m.upm)}px.` + (missing.size ? ` Not in the font (drawn as gaps): ${[...missing].join(" ")}` : ""),
    images: [await png(canvas)],
  };
}

async function renderGlyphs(d: FontDoc, list: string[], args: Args): Promise<OpResult> {
  const colors = INK[args.background === "paper" ? "paper" : "dark"];
  const overlay = args.skeleton !== false;
  const m = d.metrics;
  const cellH = 300, top = m.ascender + 140, bottom = m.descender - 60, s = cellH / (top - bottom);
  const cells = list.slice(0, 24).map((c) => ({ c, g: compileGlyph(d, c) }));
  const widths = cells.map(({ g }) => Math.max(140, ((g?.advance ?? 500) + 160) * s));
  const perRow = 6;
  const rows: number[][] = [];
  for (let i = 0; i < cells.length; i += perRow) rows.push(widths.slice(i, i + perRow));
  const width = Math.ceil(Math.max(...rows.map((r) => r.reduce((a, b) => a + b, 0))));
  const canvas = new OffscreenCanvas(width, rows.length * (cellH + 28));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  cells.forEach(({ c, g }, i) => {
    const row = Math.floor(i / perRow), col = i % perRow;
    const x0 = rows[row].slice(0, col).reduce((a, b) => a + b, 0), y0 = row * (cellH + 28), w = widths[i];
    const oy = y0 + top * s, ox = x0 + 80 * s;
    ctx.save();
    ctx.beginPath(); ctx.rect(x0, y0, w, cellH + 28); ctx.clip();
    guides(ctx, m, oy, s, canvas.width, colors, false);
    ctx.strokeStyle = colors.guide; ctx.setLineDash([3, 4]);
    for (const x of [ox, ox + (g?.advance ?? 0) * s]) { ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, y0); ctx.lineTo(Math.round(x) + 0.5, y0 + cellH); ctx.stroke(); }
    ctx.setLineDash([]);
    if (g?.contours.length) {
      ctx.fillStyle = overlay ? (colors === INK.dark ? "rgba(242,242,242,0.78)" : "rgba(20,20,20,0.72)") : colors.ink;
      ctx.fill(contourPath(g.contours, ox + g.dx * s, oy, s), "nonzero");
      if (overlay) {
        ctx.strokeStyle = colors.skel; ctx.lineWidth = 1.5;
        for (const p of g.skeleton) {
          const n = p.nodes;
          if (!n.length) continue;
          ctx.beginPath();
          const X = (v: number) => ox + (v + g.dx) * s, Y = (v: number) => oy - v * s;
          ctx.moveTo(X(n[0].x), Y(n[0].y));
          const seg = (a: typeof n[0], b: typeof n[0]) => {
            if (!a.ho && !b.hi) ctx.lineTo(X(b.x), Y(b.y));
            else ctx.bezierCurveTo(X(a.x + (a.ho?.[0] ?? 0)), Y(a.y + (a.ho?.[1] ?? 0)), X(b.x + (b.hi?.[0] ?? 0)), Y(b.y + (b.hi?.[1] ?? 0)), X(b.x), Y(b.y));
          };
          for (let k = 1; k < n.length; k++) seg(n[k - 1], n[k]);
          if (p.closed) seg(n[n.length - 1], n[0]);
          ctx.stroke();
          ctx.fillStyle = colors.node;
          for (const node of n) ctx.fillRect(X(node.x) - 2.5, Y(node.y) - 2.5, 5, 5);
        }
      }
    }
    ctx.fillStyle = colors.label;
    ctx.font = "12px ui-monospace, Menlo, monospace";
    ctx.fillText(`${c}  U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}  ${g ? `adv ${g.advance}` : "missing"}`, x0 + 8, y0 + cellH + 18);
    ctx.restore();
  });
  return { summary: `Drew ${cells.length} glyph${cells.length === 1 ? "" : "s"}${overlay ? " with skeleton (blue) and nodes" : ""}. Blue lines: ascender, cap height, x-height, baseline, descender; dashed: advance box.`, images: [await png(canvas)] };
}

// ---- glyph data -----------------------------------------------------------------------

function glyphData(d: FontDoc, c: string, withSkeleton: boolean) {
  const g = d.glyphs[c];
  const compiled = compileGlyph(d, c);
  const base = TEMPLATES[c]?.ref;
  const out: Record<string, unknown> = {
    char: c,
    codepoint: "U+" + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0"),
    status: status(d, c),
  };
  if (!g) return out;
  if (g.mode === "template" && base) out.builtFrom = `${base} plus accent marks; follows ${base}. Draw paths to make it your own.`;
  Object.assign(out, {
    lsb: g.lsb, rsb: g.rsb, cornerRadius: g.cornerRadius ?? 0,
    advance: compiled?.advance ?? null,
    inkBounds: compiled?.bounds ? Object.fromEntries(Object.entries(compiled.bounds).map(([k, v]) => [k, Math.round(v)])) : null,
    // the white actually left of and right of the ink inside the advance box
    sideSpace: compiled?.bounds ? { left: Math.round(compiled.dx + compiled.bounds.minX), right: Math.round(compiled.advance - compiled.dx - compiled.bounds.maxX) } : null,
    kernClass: kernClass(d, c),
  });
  if (withSkeleton) {
    const paths = editablePaths(d, c);
    out.paths = paths.map((p) => ({ kind: p.kind, d: pathToData(p), ...(p.nodes.some((n) => n.p !== undefined) ? { pressure: true } : {}) }));
  }
  return out;
}

interface GlyphEdit { char: string; paths?: { d: string; kind?: GlyphPath["kind"] }[]; lsb?: number; rsb?: number; cornerRadius?: number }

function readEdit(raw: unknown, i: number): GlyphEdit {
  if (!raw || typeof raw !== "object") fail(`glyphs[${i}] must be an object`);
  const e = raw as Record<string, unknown>;
  const char = oneChar(e.char, `glyphs[${i}].char`);
  const num = (k: string, lo: number, hi: number) => {
    if (e[k] === undefined || e[k] === null) return undefined;
    const v = Number(e[k]);
    if (!Number.isFinite(v)) fail(`glyphs[${i}].${k} must be a number`);
    return Math.max(lo, Math.min(hi, Math.round(v)));
  };
  let paths: GlyphEdit["paths"];
  if (e.paths !== undefined) {
    const list = typeof e.paths === "string" ? [{ d: e.paths }] : Array.isArray(e.paths) ? e.paths : fail(`glyphs[${i}].paths must be an array`);
    paths = list.map((p, k) => {
      if (typeof p === "string") return { d: p };
      if (!p || typeof p !== "object" || typeof (p as { d?: unknown }).d !== "string") fail(`glyphs[${i}].paths[${k}] needs a "d" string`);
      const kind = (p as { kind?: unknown }).kind;
      if (kind !== undefined && kind !== "stroke" && kind !== "fill") fail(`glyphs[${i}].paths[${k}].kind must be "stroke" or "fill"`);
      return { d: (p as { d: string }).d, kind: kind as GlyphPath["kind"] | undefined };
    });
  }
  return { char, paths, lsb: num("lsb", -400, 600), rsb: num("rsb", -400, 600), cornerRadius: num("cornerRadius", 0, 400) };
}

// ---- checks -------------------------------------------------------------------------

function check(d: FontDoc) {
  const m = d.metrics;
  const problems: { char: string; issue: string }[] = [];
  const missing: string[] = [];
  for (const c of CHARSET) {
    const g = compileGlyph(d, c);
    if (!d.glyphs[c]) { missing.push(c); continue; }
    if (!g || !g.contours.length) { problems.push({ char: c, issue: TEMPLATES[c]?.ref ? `empty: its base letter ${TEMPLATES[c]!.ref} is missing` : "has no ink" }); continue; }
    const b = g.bounds!;
    // accents sit above capitals, so accented letters may go higher
    const headroom = TEMPLATES[c]?.ref ? 420 : 260;
    if (b.maxY > m.ascender + headroom) problems.push({ char: c, issue: `reaches ${Math.round(b.maxY)}, far above the ascender (${m.ascender})` });
    if (b.minY < m.descender - 200) problems.push({ char: c, issue: `reaches ${Math.round(b.minY)}, far below the descender (${m.descender})` });
    if (/[a-z]/.test(c) && !"bdfhklt".includes(c) && b.maxY > m.xHeight + (m.ascender - m.xHeight) * 0.6 && c !== "i" && c !== "j") problems.push({ char: c, issue: `lowercase letter is ${Math.round(b.maxY)} tall (x-height ${m.xHeight})` });
    if (g.advance > m.upm * 2) problems.push({ char: c, issue: `very wide (advance ${g.advance})` });
  }
  const has = (c: string) => !!compileGlyph(d, c)?.contours.length;
  const languages: Record<string, string> = {
    English: "abcdefghijklmnopqrstuvwxyz", German: "äöüßÄÖÜ", French: "àâçéèêëîïôùûüÿœæÀÂÇÉÈÊËÎÏÔÙÛÜŸŒÆ", Spanish: "áéíñóúüÁÉÍÑÓÚÜ¿¡",
    Polish: "ąćęłńóśźżĄĆĘŁŃÓŚŹŻ", Czech: "áčďéěíňóřšťúůýžÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ", Turkish: "çğıöşüÇĞİÖŞÜ", Nordic: "åæøÅÆØ",
  };
  const supported = Object.entries(languages).filter(([, s]) => Array.from(s).every(has)).map(([k]) => k);
  const accented = [...ACCENTED_LOWER, ...ACCENTED_UPPER].filter(has).length;
  return {
    glyphs: `${CHARSET.length - missing.length} of ${CHARSET.length} characters present`,
    missing: missing.join("") || undefined,
    problems: problems.slice(0, 60),
    moreProblems: problems.length > 60 ? problems.length - 60 : undefined,
    languages: supported,
    accentedLetters: accented,
    kerning: { strength: d.params.kerning, handAdjustments: Object.keys(d.kerning ?? {}).length },
  };
}

// ---- the operations -------------------------------------------------------------------

const ops: Record<string, (args: Args) => Promise<OpResult>> = {
  async get_basic_info() {
    const list = await api.listFonts();
    const id = store.fontId(), d = store.doc();
    return {
      data: {
        account: userEmail(),
        editor: location.origin,
        openFont: id && d ? { id, name: d.name, view: currentView(), selectedChar: selectedChar(), saveState: store.saveState() } : null,
        fonts: list.slice(0, 50).map((f) => ({ id: f.id, name: f.name, glyphs: f.glyphCount, updatedAt: new Date(f.updatedAt).toISOString() })),
        presets: PRESETS.map((p) => p.name),
        views: VIEWS,
      },
    };
  },

  async list_fonts() {
    const list = await api.listFonts();
    return { data: list.map((f) => ({ id: f.id, name: f.name, glyphs: f.glyphCount, updatedAt: new Date(f.updatedAt).toISOString() })) };
  },

  async open_font(args) {
    const id = str(args.fontId, "fontId", true)!;
    const view = (VIEWS as string[]).includes(String(args.view)) ? (args.view as View) : currentView();
    navigate({ name: "font", id, view });
    await until(() => (store.loadError() ? fail(`Couldn't open font ${id}: ${store.loadError()}`) : store.fontId() === id && store.doc()), 20000, "the font to open");
    return { summary: `Opened “${store.doc()!.name}” in ${view}.`, data: fontInfo(id, store.doc()!) };
  },

  async create_font(args) {
    const name = (str(args.name, "name") ?? "Untitled").slice(0, 80);
    const start = args.start === "blank" ? "blank" : "template";
    const doc = newDoc(name, start);
    const preset = str(args.preset, "preset");
    if (preset) {
      const p = PRESETS.find((x) => x.name.toLowerCase() === preset.toLowerCase()) ?? fail(`Unknown preset "${preset}". Presets: ${PRESETS.map((x) => x.name).join(", ")}`);
      Object.assign(doc.params, p.params);
    }
    const created = await api.createFont(await payloadInBackground(doc));
    navigate({ name: "font", id: created.id, view: start === "blank" ? "write" : "design" });
    await until(() => store.fontId() === created.id && store.doc(), 20000, "the new font to open");
    return { summary: `Created and opened “${created.name}” (${created.id}).`, data: fontInfo(created.id, store.doc()!) };
  },

  async get_font(args) {
    const f = await font(args);
    return { data: { ...fontInfo(f.id, f.doc()), ranges: { params: Object.fromEntries(PARAM_SPECS.map((p) => [p.key, [p.min, p.max]])), choices: CHOICES, metrics: Object.fromEntries(METRIC_SPECS.map((p) => [p.key, [p.min, p.max]])) }, presets: PRESETS } };
  },

  async update_font(args) {
    await font(args);
    const notes: string[] = [];
    const preset = str(args.preset, "preset");
    const params: Partial<Params> = {};
    if (preset) Object.assign(params, (PRESETS.find((x) => x.name.toLowerCase() === preset.toLowerCase()) ?? fail(`Unknown preset "${preset}". Presets: ${PRESETS.map((x) => x.name).join(", ")}`)).params);
    if (args.params !== undefined) {
      if (!args.params || typeof args.params !== "object") fail("params must be an object");
      for (const [k, v] of Object.entries(args.params as Record<string, unknown>)) {
        const choices = CHOICES[k as keyof Params];
        if (choices) { if (!choices.includes(String(v))) fail(`${k} must be one of ${choices.join(", ")}`); (params as Record<string, unknown>)[k] = v; continue; }
        const spec = PARAM_SPECS.find((p) => p.key === k);
        if (!spec) fail(`Unknown param "${k}". Params: ${[...PARAM_SPECS.map((p) => p.key), ...Object.keys(CHOICES)].join(", ")}`);
        const n = Number(v);
        if (!Number.isFinite(n)) fail(`${k} must be a number`);
        const clamped = Math.max(spec.min, Math.min(spec.max, n));
        if (clamped !== n) notes.push(`${k} clamped to ${clamped} (range ${spec.min}–${spec.max})`);
        (params as Record<string, number>)[k] = clamped;
      }
    }
    const metrics: Partial<Metrics> = {};
    if (args.metrics !== undefined) {
      if (!args.metrics || typeof args.metrics !== "object") fail("metrics must be an object");
      for (const [k, v] of Object.entries(args.metrics as Record<string, unknown>)) {
        const spec = METRIC_SPECS.find((p) => p.key === k) ?? fail(`Unknown metric "${k}". Metrics: ${METRIC_SPECS.map((p) => p.key).join(", ")}`);
        const n = Math.round(Number(v));
        if (!Number.isFinite(n)) fail(`${k} must be a number`);
        const clamped = Math.max(spec.min, Math.min(spec.max, n));
        if (clamped !== n) notes.push(`${k} clamped to ${clamped} (range ${spec.min}–${spec.max})`);
        metrics[spec.key] = clamped;
      }
    }
    const name = str(args.name, "name")?.trim().slice(0, 80);
    const sample = str(args.sample, "sample")?.slice(0, 200);
    store.mutate((d) => ({
      ...d,
      ...(name ? { name } : {}),
      ...(sample !== undefined ? { sample } : {}),
      params: { ...d.params, ...params },
      metrics: { ...d.metrics, ...metrics },
    }));
    const d = store.doc()!;
    return { summary: "Updated the font." + (notes.length ? " " + notes.join("; ") + "." : ""), data: { name: d.name, preset: fontInfo(store.fontId()!, d).preset, params: d.params, metrics: d.metrics } };
  },

  async get_glyphs(args) {
    const f = await font(args);
    const list = chars(args.chars);
    if (list.length > 60) fail("Ask for at most 60 characters at a time");
    const withPaths = args.paths !== false;
    return { data: { metrics: f.doc().metrics, glyphs: list.map((c) => glyphData(f.doc(), c, withPaths)) } };
  },

  async set_glyphs(args) {
    const f = await font(args);
    if (!Array.isArray(args.glyphs) || !args.glyphs.length) fail("glyphs must be a non-empty array");
    if (args.glyphs.length > 60) fail("Change at most 60 glyphs at a time");
    const edits = args.glyphs.map(readEdit);
    const parsed = edits.map((e) => {
      try {
        return e.paths?.flatMap((p) => parsePathData(p.d, p.kind ?? "stroke"));
      } catch (error) {
        return fail(`${e.char}: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
    parsed.forEach((paths, i) => {
      for (const p of paths ?? []) for (const n of p.nodes) {
        if (Math.abs(n.x) > 4000 || Math.abs(n.y) > 4000) fail(`${edits[i].char}: a point at (${Math.round(n.x)}, ${Math.round(n.y)}) is far outside the letter area; use font units with the baseline at y=0 and y pointing up`);
      }
    });
    store.mutate((d) => {
      const glyphs = { ...d.glyphs };
      edits.forEach((e, i) => {
        const prev = glyphs[e.char];
        let next: Glyph = parsed[i] ? customGlyph(parsed[i]!, "edit", prev) : prev ?? (TEMPLATES[e.char] ? templateGlyph() : customGlyph([], "edit"));
        if (e.lsb !== undefined) next = { ...next, lsb: e.lsb };
        if (e.rsb !== undefined) next = { ...next, rsb: e.rsb };
        if (e.cornerRadius !== undefined) next = { ...next, ...(e.cornerRadius ? { cornerRadius: e.cornerRadius } : { cornerRadius: undefined }) };
        glyphs[e.char] = next;
      });
      return { ...d, glyphs };
    });
    if (args.show !== false) setSelectedChar(edits[0].char);
    const d = f.doc();
    const result = edits.map((e) => {
      const g = compileGlyph(d, e.char);
      const warnings: string[] = [];
      if (parsed.length && g && !g.contours.length && (parsed[edits.indexOf(e)]?.length ?? 0) > 0) warnings.push("the paths produced no ink");
      if (g?.bounds && g.bounds.maxY > d.metrics.ascender + 260) warnings.push("reaches far above the ascender");
      if (g?.bounds && g.bounds.minY < d.metrics.descender - 200) warnings.push("reaches far below the descender");
      return { char: e.char, advance: g?.advance ?? null, inkBounds: g?.bounds ? Object.fromEntries(Object.entries(g.bounds).map(([k, v]) => [k, Math.round(v)])) : null, ...(warnings.length ? { warnings } : {}) };
    });
    return { summary: `Changed ${edits.length} glyph${edits.length === 1 ? "" : "s"} (one undo step).`, data: result };
  },

  async reset_glyphs(args) {
    await font(args);
    const list = chars(args.chars);
    const to = args.to === "empty" || args.to === "remove" ? args.to : "template";
    const skipped: string[] = [];
    store.mutate((d) => {
      const glyphs = { ...d.glyphs };
      for (const c of list) {
        if (to === "remove") delete glyphs[c];
        else if (to === "empty") glyphs[c] = customGlyph([], "edit", glyphs[c]);
        else if (TEMPLATES[c]) glyphs[c] = { ...templateGlyph(), lsb: glyphs[c]?.lsb ?? 0, rsb: glyphs[c]?.rsb ?? 0 };
        else skipped.push(c);
      }
      return { ...d, glyphs };
    });
    return { summary: `Set ${list.length - skipped.length} glyph${list.length - skipped.length === 1 ? "" : "s"} to ${to}.` + (skipped.length ? ` No built-in letter for: ${skipped.join("")}` : "") };
  },

  async render_text(args) {
    const f = await font(args);
    return renderText(f.doc(), args);
  },

  async render_glyphs(args) {
    const f = await font(args);
    const list = chars(args.chars);
    if (!list.length) fail("chars is empty");
    return renderGlyphs(f.doc(), list, args);
  },

  async get_kerning(args) {
    const f = await font(args);
    const d = f.doc();
    const pairs = Array.isArray(args.pairs) ? args.pairs.map(String) : typeof args.pairs === "string" ? args.pairs.split(/[\s,]+/).filter(Boolean) : fail("pairs must be a list like [\"AV\", \"To\"]");
    return {
      data: {
        strength: d.params.kerning,
        pairs: pairs.slice(0, 200).map((p) => {
          const [l, r] = Array.from(p);
          if (!l || !r || Array.from(p).length !== 2) return { pair: p, error: "a pair is exactly two characters" };
          const key = pairKey(kernClass(d, l), kernClass(d, r));
          const manual = d.kerning?.[key] ?? 0;
          const total = pairKern(d, l, r);
          return { pair: p, classes: key, automatic: total - manual, adjustment: manual, total };
        }),
      },
    };
  },

  async set_kerning(args) {
    const f = await font(args);
    const list = Array.isArray(args.adjustments) ? args.adjustments : [];
    if (args.strength === undefined && !list.length) fail("Pass strength and/or adjustments");
    const changes: Record<string, number> = {};
    list.forEach((a, i) => {
      const { pair, value } = (a ?? {}) as { pair?: unknown; value?: unknown };
      const p = Array.from(String(pair ?? ""));
      if (p.length !== 2) fail(`adjustments[${i}].pair must be exactly two characters`);
      const v = Math.round(Number(value ?? 0));
      if (!Number.isFinite(v) || Math.abs(v) > 400) fail(`adjustments[${i}].value must be between -400 and 400`);
      changes[pairKey(kernClass(f.doc(), p[0]), kernClass(f.doc(), p[1]))] = v;
    });
    const strength = args.strength === undefined ? undefined : Math.max(0, Math.min(1.5, Number(args.strength)));
    if (strength !== undefined && !Number.isFinite(strength)) fail("strength must be a number between 0 and 1.5");
    store.mutate((d) => {
      const kerning = { ...(d.kerning ?? {}) };
      for (const [k, v] of Object.entries(changes)) { if (v) kerning[k] = v; else delete kerning[k]; }
      return { ...d, kerning, params: strength === undefined ? d.params : { ...d.params, kerning: strength } };
    });
    return { summary: `Kerning updated${strength !== undefined ? ` (strength ${strength})` : ""}; ${Object.keys(changes).length} adjustment${Object.keys(changes).length === 1 ? "" : "s"}.`, data: { adjustments: f.doc().kerning ?? {} } };
  },

  async check_font(args) {
    const f = await font(args);
    return { data: check(f.doc()) };
  },

  async export_font(args) {
    const f = await font(args);
    const { buildFont, familyName } = await import("./otf");
    const bytes = new Uint8Array(buildFont(f.doc()));
    const name = `${familyName(f.doc()).replace(/\s+/g, "-")}.otf`;
    return { summary: `Built ${name} (${Math.round(bytes.length / 1024)} KB, OpenType CFF with kerning).`, files: [{ name, mimeType: "font/otf", data: base64(bytes) }] };
  },

  async list_versions(args) {
    await font(args);
    await store.loadVersions();
    return { data: store.versions().map((v) => ({ id: v.id, label: v.label, auto: v.auto, createdAt: new Date(v.createdAt).toISOString() })) };
  },

  async save_version(args) {
    await font(args);
    const v = await store.snapshot(str(args.label, "label")?.slice(0, 80));
    if (!v) fail("Couldn't save a version (fonts made without an account have no history)");
    return { summary: `Saved version “${v.label}”.`, data: { id: v.id, label: v.label } };
  },

  async restore_version(args) {
    await font(args);
    const id = str(args.versionId, "versionId", true)!;
    await store.loadVersions();
    const v = store.versions().find((x) => x.id === id) ?? fail(`No version ${id} on this font (see list_versions)`);
    await store.restoreVersion(v);
    return { summary: `Restored “${v.label}”. undo brings back what was there before.` };
  },

  async undo(args) {
    await font(args);
    const n = Math.max(1, Math.min(50, Number(args.steps ?? 1)));
    let done = 0;
    for (; done < n && store.canUndo(); done++) store.undo();
    return { summary: done ? `Undid ${done} step${done === 1 ? "" : "s"}.` : "Nothing to undo." };
  },

  async redo(args) {
    await font(args);
    const n = Math.max(1, Math.min(50, Number(args.steps ?? 1)));
    let done = 0;
    for (; done < n && store.canRedo(); done++) store.redo();
    return { summary: done ? `Redid ${done} step${done === 1 ? "" : "s"}.` : "Nothing to redo." };
  },

  async show(args) {
    const f = await font(args);
    const view = args.view === undefined ? currentView() : (VIEWS as string[]).includes(String(args.view)) ? (args.view as View) : fail(`view must be one of ${VIEWS.join(", ")}`);
    if (args.char !== undefined) setSelectedChar(oneChar(args.char));
    navigate({ name: "font", id: f.id, view });
    return { summary: `Showing ${view}${args.char ? ` at “${args.char}”` : ""}.` };
  },
};

/** Runs one tool call from an agent on the open editor, one at a time. */
let queue = Promise.resolve<unknown>(undefined);
export function runOp(op: string, args: Args): Promise<OpResult> {
  const fn = ops[op];
  if (!fn) return Promise.reject(new Error(`Unknown tool "${op}"`));
  const result = queue.then(() => fn(args ?? {}));
  queue = result.catch(() => undefined);
  return result;
}

export const OP_NAMES = Object.keys(ops);
