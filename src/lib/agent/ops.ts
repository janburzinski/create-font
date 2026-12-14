import type { FontDoc, Glyph, GlyphPath, Metrics, Params, PathNode, FontInfo } from "../../types/font";
import type { View } from "../../types/ui";
import type { AgentBackend, OpResult } from "../../types/agent";
import type { ZipEntry } from "../../types/export";
import { ACCENTED_LOWER, ACCENTED_UPPER, CHARSET, CHARSET_GROUPS } from "../../constants/charset";
import { METRIC_SPECS, PRESETS, SHAPE_SPECS, SPACING_SPECS, STROKE_SPECS } from "../../constants/defaults";
import { LICENSES } from "../../constants/font-info";
import { compileGlyph, editablePaths } from "../glyphs/compile";
import { customGlyph, newDoc, templateGlyph, cleanInfo } from "../font/doc";
import { kernClass, pairKern, pairKey } from "../glyphs/kerning";
import { checkNodes, parsePathData, pathToData } from "../glyphs/svg-path";
import { fontNames } from "../font/font-info";
import { TEMPLATES } from "../glyphs/template";
import { familyFileName, familyMembers, fontFaceCss, penPlans } from "../export/webfont";
import { zip } from "../export/zip";
import { renderGlyphs, renderText } from "./render";
import { base64 } from "./raster";

/**
 * What every agent tool does, written once against a backend: the user's open editor (live-ops.ts)
 * or the saved fonts on the server (worker/mcp/headless.ts).
 */

type Args = Record<string, unknown>;
export type Ops = Record<string, (args: Args) => Promise<OpResult>>;
const VIEWS: View[] = ["design", "glyphs", "write", "test"];
const PARAM_SPECS = [...STROKE_SPECS, ...SHAPE_SPECS, ...SPACING_SPECS];
const CHOICES: Partial<Record<keyof Params, string[]>> = { cap: ["round", "flat", "square"], join: ["round", "miter", "bevel"] };

export function fail(message: string): never {
  throw new Error(message);
}

const str = (v: unknown, name: string, required = false): string | undefined => {
  if (v === undefined || v === null || v === "") return required ? fail(`${name} is required`) : undefined;
  if (typeof v !== "string") fail(`${name} must be a string`);
  return v;
};

const oneChar = (v: unknown, name = "char") => {
  const s = str(v, name, true)!.normalize("NFC");
  if (Array.from(s).length !== 1) fail(`${name} must be exactly one character, got "${s}"`);
  if (/^[\uD800-\uDFFF]$/.test(s)) fail(`${name} is half of a surrogate pair, not a character`);
  return s;
};

const chars = (v: unknown, name = "chars"): string[] => {
  if (typeof v === "string") return [...new Set(Array.from(v.normalize("NFC")).filter((c) => !/\s/.test(c) || c === " " || c === "\u00A0"))];
  if (Array.isArray(v)) return [...new Set(v.map((c, i) => oneChar(c, `${name}[${i}]`)))];
  return fail(`${name} must be a string of characters or an array of single characters`);
};

const viewArg = (v: unknown): View | undefined => (v === undefined || v === null ? undefined : (VIEWS as string[]).includes(String(v)) ? (v as View) : fail(`view must be one of ${VIEWS.join(", ")}`));
const savedNote = (s: { note?: string }) => (s.note ? " " + s.note : "");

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

function fontInfo(id: string, d: FontDoc, saveState?: string) {
  const preset = PRESETS.find((p) => Object.entries(p.params).every(([k, v]) => d.params[k as keyof Params] === v))?.name ?? null;
  return {
    id,
    name: d.name,
    preset,
    metrics: d.metrics,
    params: d.params,
    sample: d.sample,
    kerning: { strength: d.params.kerning, adjustments: d.kerning ?? {} },
    info: d.info ?? {},
    exportsAs: (({ family, style, weight, italic, postScript, version }) => ({ family, style, weight, italic, file: postScript + ".otf", version }))(fontNames(d)),
    glyphs: glyphSummary(d),
    ...(saveState ? { saveState } : {}),
  };
}

function glyphData(d: FontDoc, c: string, withSkeleton: boolean, format: "svg" | "nodes" = "svg") {
  const g = d.glyphs[c];
  const compiled = compileGlyph(d, c);
  const base = TEMPLATES[c]?.ref;
  const out: Record<string, unknown> = {
    char: c,
    codepoint: "U+" + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0"),
    status: status(d, c),
  };
  if (c === " " || c === "\u00A0") return { ...out, status: "space", advance: compiled?.advance ?? null };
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
    const r = (v: number) => Math.round(v * 100) / 100;
    const node = (n: PathNode) => ({
      x: r(n.x), y: r(n.y),
      ...(n.hi ? { hi: [r(n.hi[0]), r(n.hi[1])] } : {}), ...(n.ho ? { ho: [r(n.ho[0]), r(n.ho[1])] } : {}),
      ...(n.w !== undefined ? { w: n.w } : {}), ...(n.p !== undefined ? { p: n.p } : {}),
      ...(n.corner !== undefined ? { corner: n.corner } : {}), ...(n.round !== undefined ? { round: n.round } : {}),
    });
    out.paths = format === "nodes"
      ? paths.map((p) => ({ kind: p.kind, closed: p.closed, nodes: p.nodes.map(node) }))
      : paths.map((p) => ({ kind: p.kind, d: pathToData(p), ...(p.nodes.some((n) => n.p !== undefined || n.w !== undefined) ? { lossy: "has per-point pen width or pressure; use format:\"nodes\" to keep it" } : {}) }));
  }
  return out;
}

type PathInput = { d: string; kind?: GlyphPath["kind"] } | { nodes: unknown[]; kind?: GlyphPath["kind"]; closed?: boolean };
interface GlyphEdit { char: string; paths?: PathInput[]; lsb?: number; rsb?: number; cornerRadius?: number }

const finite = (v: unknown, what: string) => { const n = Number(v); if (!Number.isFinite(n)) fail(`${what} must be a finite number`); return n; };
const pair = (v: unknown, what: string): [number, number] | undefined => {
  if (v === undefined || v === null) return undefined;
  if (!Array.isArray(v) || v.length !== 2) fail(`${what} must be [dx, dy]`);
  return [finite(v[0], what), finite(v[1], what)];
};

/** Turns one path input (SVG data or nodes from get_glyphs format:"nodes") into skeleton paths. */
function toPaths(p: PathInput, where: string): GlyphPath[] {
  const kind = p.kind ?? "stroke";
  if ("d" in p) return parsePathData(p.d, kind);
  if (!Array.isArray(p.nodes) || !p.nodes.length) fail(`${where}.nodes must be a non-empty array`);
  if (p.nodes.length > 2000) fail(`${where} has too many nodes (at most 2000)`);
  const nodes: PathNode[] = p.nodes.map((raw, k) => {
    const n = (raw ?? {}) as Record<string, unknown>;
    const at = `${where}.nodes[${k}]`;
    const node: PathNode = { x: finite(n.x, at + ".x"), y: finite(n.y, at + ".y") };
    const hi = pair(n.hi, at + ".hi"), ho = pair(n.ho, at + ".ho");
    if (hi) node.hi = hi;
    if (ho) node.ho = ho;
    if (n.w !== undefined) node.w = Math.max(0.05, Math.min(4, finite(n.w, at + ".w")));
    if (n.p !== undefined) node.p = Math.max(0, Math.min(1, finite(n.p, at + ".p")));
    if (n.corner !== undefined) node.corner = !!n.corner;
    if (n.round !== undefined) node.round = Math.max(0, Math.min(400, finite(n.round, at + ".round")));
    return node;
  });
  const path: GlyphPath = { id: crypto.randomUUID().slice(0, 8), kind, closed: !!p.closed && nodes.length > 2, nodes };
  checkNodes([path]);
  return [path];
}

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
    paths = list.map((p, k): PathInput => {
      if (typeof p === "string") return { d: p };
      const o = (p ?? {}) as Record<string, unknown>;
      if (typeof o.d !== "string" && !Array.isArray(o.nodes)) fail(`glyphs[${i}].paths[${k}] needs "d" (SVG path data) or "nodes"`);
      if (o.kind !== undefined && o.kind !== "stroke" && o.kind !== "fill") fail(`glyphs[${i}].paths[${k}].kind must be "stroke" or "fill"`);
      const kind = o.kind as GlyphPath["kind"] | undefined;
      return typeof o.d === "string" ? { d: o.d, kind } : { nodes: o.nodes as unknown[], kind, closed: o.closed === true };
    });
  }
  return { char, paths, lsb: num("lsb", -400, 600), rsb: num("rsb", -400, 600), cornerRadius: num("cornerRadius", 0, 400) };
}

function check(d: FontDoc) {
  const m = d.metrics;
  const problems: { char: string; issue: string }[] = [];
  const missing: string[] = [], empty: string[] = [];
  // everything the exported font will contain: the character set plus anything else drawn
  const all = [...new Set([...CHARSET, ...Object.keys(d.glyphs)])].filter((c) => c !== " " && c !== "\u00A0");
  const inked = (c: string) => !!compileGlyph(d, c)?.contours.length;
  for (const c of all) {
    if (!d.glyphs[c]) { if (CHARSET.includes(c)) missing.push(c); continue; }
    const g = compileGlyph(d, c);
    if (!g || !g.contours.length) { empty.push(c); continue; }
    const b = g.bounds!;
    // accents sit above capitals, so accented letters may go higher
    const headroom = TEMPLATES[c]?.ref ? 420 : 260;
    if (b.maxY > m.ascender + headroom) problems.push({ char: c, issue: `reaches ${Math.round(b.maxY)}, far above the ascender (${m.ascender})` });
    if (b.minY < m.descender - 200) problems.push({ char: c, issue: `reaches ${Math.round(b.minY)}, far below the descender (${m.descender})` });
    if (/[a-z]/.test(c) && !"bdfhklt".includes(c) && b.maxY > m.xHeight + (m.ascender - m.xHeight) * 0.6 && c !== "i" && c !== "j") problems.push({ char: c, issue: `lowercase letter is ${Math.round(b.maxY)} tall (x-height ${m.xHeight})` });
    if (g.advance > m.upm * 2) problems.push({ char: c, issue: `very wide (advance ${g.advance})` });
  }
  const az = "abcdefghijklmnopqrstuvwxyz", AZ = az.toUpperCase();
  const languages: Record<string, string> = {
    English: az + AZ, German: az + AZ + "äöüßÄÖÜ", French: az + AZ + "àâçéèêëîïôùûüÿœæÀÂÇÉÈÊËÎÏÔÙÛÜŸŒÆ«»", Spanish: az + AZ + "áéíñóúüÁÉÍÑÓÚÜ¿¡",
    Portuguese: az + AZ + "áâãàçéêíóôõúÁÂÃÀÇÉÊÍÓÔÕÚ", Italian: az + AZ + "àèéìíîòóùúÀÈÉÌÍÎÒÓÙÚ", Polish: az + AZ + "ąćęłńóśźżĄĆĘŁŃÓŚŹŻ",
    Czech: az + AZ + "áčďéěíňóřšťúůýžÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ", Turkish: az + AZ + "çğıöşüÇĞİÖŞÜ", Nordic: az + AZ + "åæøäöÅÆØÄÖ",
    Icelandic: az + AZ + "áðéíóúýþæöÁÐÉÍÓÚÝÞÆÖ", Latvian: az + AZ + "āčēģīķļņšūžĀČĒĢĪĶĻŅŠŪŽ", Lithuanian: az + AZ + "ąčęėįšųūžĄČĘĖĮŠŲŪŽ",
  };
  const coverage = Object.entries(languages).map(([name, set]) => {
    const lacking = [...new Set(Array.from(set))].filter((c) => !inked(c));
    return { name, lacking };
  });
  return {
    glyphs: `${all.filter(inked).length} of ${all.length} glyphs have ink`,
    missing: missing.join("") || undefined,
    definedButEmpty: empty.join("") || undefined,
    problems: problems.slice(0, 60),
    moreProblems: problems.length > 60 ? problems.length - 60 : undefined,
    languages: coverage.filter((l) => !l.lacking.length).map((l) => l.name),
    almost: Object.fromEntries(coverage.filter((l) => l.lacking.length && l.lacking.length <= 12).map((l) => [l.name, l.lacking.join("")])) as Record<string, string>,
    accentedLetters: [...ACCENTED_LOWER, ...ACCENTED_UPPER].filter(inked).length,
    kerning: { strength: d.params.kerning, handAdjustments: Object.keys(d.kerning ?? {}).length },
  };
}

/** A summary of the font list for agents. */
const listed = (list: { id: string; name: string; glyphCount: number; updatedAt: number }[]) =>
  list.map((f) => ({ id: f.id, name: f.name, glyphs: f.glyphCount, updatedAt: new Date(f.updatedAt).toISOString() }));

const presetParams = (name: string) => (PRESETS.find((x) => x.name.toLowerCase() === name.toLowerCase()) ?? fail(`Unknown preset "${name}". Presets: ${PRESETS.map((x) => x.name).join(", ")}`)).params;

/** The tools, bound to where they run. */
export function createOps(b: AgentBackend): Ops {
  return {
    async get_basic_info() {
      const [list, current] = await Promise.all([b.listFonts(), b.current()]);
      return {
        data: {
          account: b.account,
          editor: b.editorUrl,
          working: b.where === "editor"
            ? "live in the user's open create tab: they see every change as you make it"
            : "on the saved fonts: create isn't open in a browser right now. Changes save to the account; the user sees them, and a version from before them, when they open create.",
          ...(b.where === "editor" ? { openFont: current } : { currentFont: current }),
          fonts: listed(list.slice(0, 50)),
          presets: PRESETS.map((p) => p.name),
          views: VIEWS,
        },
      };
    },

    async list_fonts() {
      return { data: listed(await b.listFonts()) };
    },

    async open_font(args) {
      const id = str(args.fontId, "fontId", true)!;
      const f = await b.open(id, viewArg(args.view));
      return {
        summary: b.where === "editor" ? `Opened “${f.doc.name}” in ${f.view ?? "the editor"}.` : `Now working on “${f.doc.name}”; tools without fontId use it. create isn't open in a browser, so nothing moved on screen.`,
        data: fontInfo(f.id, f.doc, b.saveState?.()),
      };
    },

    async create_font(args) {
      const name = (str(args.name, "name") ?? "Untitled").slice(0, 80);
      const start = args.start === "blank" ? "blank" : "template";
      const doc = newDoc(name, start);
      const preset = str(args.preset, "preset");
      if (preset) Object.assign(doc.params, presetParams(preset));
      const f = await b.create(doc, start === "blank" ? "write" : "design");
      return {
        summary: b.where === "editor" ? `Created and opened “${f.doc.name}” (${f.id}).` : `Created “${f.doc.name}” (${f.id}) in the user's account; tools without fontId now use it.`,
        data: fontInfo(f.id, f.doc, b.saveState?.()),
      };
    },

    async get_font(args) {
      const f = await b.read(str(args.fontId, "fontId"));
      return { data: { ...fontInfo(f.id, f.doc, f.open ? b.saveState?.() : undefined), ranges: { params: Object.fromEntries(PARAM_SPECS.map((p) => [p.key, [p.min, p.max]])), choices: CHOICES, metrics: Object.fromEntries(METRIC_SPECS.map((p) => [p.key, [p.min, p.max]])) }, presets: PRESETS } };
    },

    async update_font(args) {
      const notes: string[] = [];
      const preset = str(args.preset, "preset");
      const params: Partial<Params> = {};
      if (preset) Object.assign(params, presetParams(preset));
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
      let rawInfo: Record<string, unknown> | undefined;
      if (args.info !== undefined) {
        if (!args.info || typeof args.info !== "object" || Array.isArray(args.info)) fail("info must be an object");
        rawInfo = { ...(args.info as Record<string, unknown>) };
        const known = ["family", "style", "weight", "italic", "version", "designer", "designerUrl", "manufacturer", "vendorUrl", "vendorId", "copyright", "trademark", "license", "licenseUrl", "embedding", "description"];
        for (const k of Object.keys(rawInfo)) if (!known.includes(k)) fail(`Unknown info field "${k}". Fields: ${known.join(", ")}`);
        if (rawInfo.weight !== undefined && rawInfo.weight !== null && !(typeof rawInfo.weight === "number" && rawInfo.weight >= 100 && rawInfo.weight <= 900 && rawInfo.weight % 100 === 0)) fail("info.weight must be 100, 200, … 900 (or null for automatic)");
        if (rawInfo.license === "OFL") rawInfo.license = LICENSES.ofl.text, rawInfo.licenseUrl ??= LICENSES.ofl.url;
      }
      const f = await b.edit(str(args.fontId, "fontId"), (d) => {
        const next: FontDoc = {
          ...d,
          ...(name ? { name } : {}),
          ...(sample !== undefined ? { sample } : {}),
          params: { ...d.params, ...params },
          metrics: { ...d.metrics, ...metrics },
        };
        if (rawInfo) {
          // null clears a field back to its default
          const info: FontInfo | null = cleanInfo({ ...(d.info ?? {}), ...Object.fromEntries(Object.entries(rawInfo).map(([k, v]) => [k, v === null ? undefined : v])) });
          delete next.info;
          if (info) next.info = info;
        }
        return next;
      });
      const d = f.doc;
      const info = fontInfo(f.id, d);
      return { summary: "Updated the font." + (notes.length ? " " + notes.join("; ") + "." : "") + savedNote(f), data: { name: d.name, preset: info.preset, params: d.params, metrics: d.metrics, info: d.info ?? {}, exportsAs: info.exportsAs, saved: f.saved } };
    },

    async get_glyphs(args) {
      const f = await b.read(str(args.fontId, "fontId"));
      const list = chars(args.chars);
      if (list.length > 60) fail("Ask for at most 60 characters at a time");
      const withPaths = args.paths !== false;
      const format = args.format === "nodes" ? "nodes" : "svg";
      return { data: { metrics: f.doc.metrics, glyphs: list.map((c) => glyphData(f.doc, c, withPaths, format)) } };
    },

    async set_glyphs(args) {
      if (!Array.isArray(args.glyphs) || !args.glyphs.length) fail("glyphs must be a non-empty array");
      if (args.glyphs.length > 60) fail("Change at most 60 glyphs at a time");
      const edits = args.glyphs.map(readEdit);
      const parsed = edits.map((e, i) => {
        try {
          return e.paths?.flatMap((p, k) => toPaths(p, `glyphs[${i}].paths[${k}]`));
        } catch (error) {
          return fail(`${e.char}: ${error instanceof Error ? error.message : String(error)}`);
        }
      });
      let before: (Glyph["mode"] | undefined)[] = [];
      const f = await b.edit(str(args.fontId, "fontId"), (d) => {
        before = edits.map((e) => d.glyphs[e.char]?.mode);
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
      }, args.show === false ? undefined : edits[0].char);
      const d = f.doc;
      const result = edits.map((e, i) => {
        const g = compileGlyph(d, e.char);
        const warnings: string[] = [];
        if (g && !g.contours.length && (parsed[i]?.length ?? 0) > 0) warnings.push("the paths produced no ink");
        const base = TEMPLATES[e.char]?.ref;
        if (parsed[i] && base && before[i] !== "custom") warnings.push(`now drawn on its own: it no longer follows ${base}'s shape, spacing or kerning (reset_glyphs brings that back)`);
        if (g?.bounds && g.bounds.maxY > d.metrics.ascender + (base ? 420 : 260)) warnings.push("reaches far above the ascender");
        if (g?.bounds && g.bounds.minY < d.metrics.descender - 200) warnings.push("reaches far below the descender");
        return { char: e.char, advance: g?.advance ?? null, inkBounds: g?.bounds ? Object.fromEntries(Object.entries(g.bounds).map(([k, v]) => [k, Math.round(v)])) : null, ...(warnings.length ? { warnings } : {}) };
      });
      return { summary: `Changed ${edits.length} glyph${edits.length === 1 ? "" : "s"} (one undo step).` + savedNote(f), data: { glyphs: result, saved: f.saved } };
    },

    async reset_glyphs(args) {
      const list = chars(args.chars);
      const to = args.to === "empty" || args.to === "remove" ? args.to : "template";
      const skipped: string[] = [];
      const f = await b.edit(str(args.fontId, "fontId"), (d) => {
        skipped.length = 0;
        const glyphs = { ...d.glyphs };
        for (const c of list) {
          if (to === "remove") delete glyphs[c];
          else if (to === "empty") glyphs[c] = customGlyph([], "edit", glyphs[c]);
          else if (TEMPLATES[c]) glyphs[c] = { ...templateGlyph(), lsb: glyphs[c]?.lsb ?? 0, rsb: glyphs[c]?.rsb ?? 0 };
          else skipped.push(c);
        }
        return { ...d, glyphs };
      });
      const n = list.length - skipped.length;
      return { summary: `Set ${n} glyph${n === 1 ? "" : "s"} to ${to}.` + (skipped.length ? ` No built-in letter for: ${skipped.join("")}` : "") + savedNote(f), data: { saved: f.saved } };
    },

    async render_text(args) {
      const f = await b.read(str(args.fontId, "fontId"));
      return renderText(f.doc, { text: str(args.text, "text"), size: args.size === undefined ? undefined : Number(args.size), background: String(args.background ?? ""), guides: args.guides === true });
    },

    async render_glyphs(args) {
      const f = await b.read(str(args.fontId, "fontId"));
      const list = chars(args.chars);
      if (!list.length) fail("chars is empty");
      return renderGlyphs(f.doc, list, { skeleton: args.skeleton !== false, background: String(args.background ?? "") });
    },

    async get_kerning(args) {
      const d = (await b.read(str(args.fontId, "fontId"))).doc;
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
      const list = Array.isArray(args.adjustments) ? args.adjustments : [];
      if (args.strength === undefined && !list.length) fail("Pass strength and/or adjustments");
      const wanted = list.map((a, i) => {
        const { pair, value } = (a ?? {}) as { pair?: unknown; value?: unknown };
        const p = Array.from(String(pair ?? ""));
        if (p.length !== 2) fail(`adjustments[${i}].pair must be exactly two characters`);
        const v = Math.round(Number(value ?? 0));
        if (!Number.isFinite(v) || Math.abs(v) > 400) fail(`adjustments[${i}].value must be between -400 and 400`);
        return { l: p[0], r: p[1], v };
      });
      const strength = args.strength === undefined ? undefined : Math.max(0, Math.min(1.5, Number(args.strength)));
      if (strength !== undefined && !Number.isFinite(strength)) fail("strength must be a number between 0 and 1.5");
      let count = 0;
      const f = await b.edit(str(args.fontId, "fontId"), (d) => {
        const changes: Record<string, number> = {};
        for (const { l, r, v } of wanted) changes[pairKey(kernClass(d, l), kernClass(d, r))] = v;
        count = Object.keys(changes).length;
        const kerning = { ...(d.kerning ?? {}) };
        for (const [k, v] of Object.entries(changes)) { if (v) kerning[k] = v; else delete kerning[k]; }
        return { ...d, kerning, params: strength === undefined ? d.params : { ...d.params, kerning: strength } };
      });
      return { summary: `Kerning updated${strength !== undefined ? ` (strength ${strength})` : ""}; ${count} adjustment${count === 1 ? "" : "s"}.` + savedNote(f), data: { adjustments: f.doc.kerning ?? {}, saved: f.saved } };
    },

    async check_font(args) {
      return { data: check((await b.read(str(args.fontId, "fontId"))).doc) };
    },

    async export_font(args) {
      const d = (await b.read(str(args.fontId, "fontId"))).doc;
      const format = args.format === undefined || args.format === null ? "otf" : args.format;
      if (format !== "otf" && format !== "woff2") fail('format must be "otf" or "woff2"');
      const kb = (n: number) => `${Math.round(n / 1024)} KB`;
      if (args.family !== undefined && args.family !== null) {
        if (typeof args.family !== "object" || Array.isArray(args.family)) fail("family must be an object like { weights: [400, 700], italic: true }");
        const fam = args.family as Record<string, unknown>;
        const weights = Array.isArray(fam.weights) ? fam.weights : fail("family.weights must be a list of weight classes, e.g. [400, 700]");
        if (!weights.length || weights.length > 9) fail("family.weights needs 1 to 9 weights");
        for (const w of weights) if (!(typeof w === "number" && w >= 100 && w <= 900 && w % 100 === 0)) fail("family.weights must be 100, 200, … 900");
        const slant = fam.slant === undefined || fam.slant === null ? undefined : Number(fam.slant);
        if (slant !== undefined && !(Number.isFinite(slant) && slant >= 1 && slant <= 30)) fail("family.slant must be 1–30 degrees");
        const plans = penPlans(d);
        const skipped = (weights as number[]).filter((w) => !plans[w].available);
        const possible = Object.keys(plans).map(Number).filter((w) => plans[w].available);
        if (skipped.length === weights.length) fail(`None of those weights fit this font: heavier ones would close its counters. It can make ${possible.join(", ")}.`);
        const formats = [format] as ("otf" | "woff2")[];
        const members = familyMembers(d, { weights: weights as number[], italic: fam.italic === true, slant });
        const fonts = b.buildMany ? await b.buildMany(members, formats) : [];
        if (!b.buildMany) for (const member of members) fonts.push(await b.build(member, formats));
        const entries: ZipEntry[] = fonts.map((x) => ({ name: `${x.base}.${format}`, data: x[format]! }));
        entries.push({ name: `${familyFileName(d)}.css`, data: new TextEncoder().encode(fontFaceCss(fonts, formats)) });
        const data = await zip(entries);
        const name = `${familyFileName(d)}.zip`;
        return {
          summary: `Built ${name} (${kb(data.length)}): ${fonts.length} styles of “${fonts[0].names.family}” as .${format}, with a stylesheet.` + (skipped.length ? ` Left out ${skipped.join(", ")}: heavier than ${Math.max(...possible)} this font's counters would close.` : ""),
          data: { styles: fonts.map((x) => ({ file: `${x.base}.${format}`, style: x.names.style, weight: x.names.weight, italic: x.names.italic, kb: Math.round(x[format]!.length / 1024) })) },
          files: [{ name, mimeType: "application/zip", data: base64(data) }],
        };
      }
      if (format === "woff2") {
        const w = await b.build(d, ["otf", "woff2"]);
        const name = `${w.base}.woff2`;
        return { summary: `Built ${name} (${kb(w.woff2!.length)}, ${Math.round(100 - (w.woff2!.length / w.otf!.length) * 100)}% smaller than the .otf). The @font-face rule for it:\n\n${fontFaceCss([w], ["woff2"])}`, files: [{ name, mimeType: "font/woff2", data: base64(w.woff2!) }] };
      }
      const o = await b.build(d, ["otf"]);
      const name = `${o.base}.otf`;
      return { summary: `Built ${name} (${kb(o.otf!.length)}, OpenType CFF with kerning).`, files: [{ name, mimeType: "font/otf", data: base64(o.otf!) }] };
    },

    async list_versions(args) {
      const list = await b.versions(str(args.fontId, "fontId"));
      return { data: list.map((v) => ({ id: v.id, label: v.label, auto: v.auto, createdAt: new Date(v.createdAt).toISOString() })) };
    },

    async save_version(args) {
      const v = await b.snapshot(str(args.fontId, "fontId"), str(args.label, "label")?.slice(0, 80));
      return { summary: `Saved version “${v.label}”. The user finds it in History.`, data: { id: v.id, label: v.label } };
    },

    async restore_version(args) {
      const r = await b.restore(str(args.fontId, "fontId"), str(args.versionId, "versionId", true)!);
      return { summary: `Restored “${r.label}”. undo brings back what was there before.` + savedNote(r), data: { saved: r.saved } };
    },

    async undo(args) {
      const n = Math.max(1, Math.min(50, Number(args.steps ?? 1) || 1));
      const r = await b.step(str(args.fontId, "fontId"), "undo", n);
      return { summary: (r.steps ? `Undid ${r.steps} step${r.steps === 1 ? "" : "s"}.` : r.reason ?? "Nothing to undo.") + savedNote(r), data: { steps: r.steps, saved: r.saved } };
    },

    async redo(args) {
      const n = Math.max(1, Math.min(50, Number(args.steps ?? 1) || 1));
      const r = await b.step(str(args.fontId, "fontId"), "redo", n);
      return { summary: (r.steps ? `Redid ${r.steps} step${r.steps === 1 ? "" : "s"}.` : r.reason ?? "Nothing to redo.") + savedNote(r), data: { steps: r.steps, saved: r.saved } };
    },

    async show(args) {
      const char = args.char === undefined ? undefined : oneChar(args.char);
      return { summary: await b.show(str(args.fontId, "fontId"), viewArg(args.view), char) };
    },
  };
}

export const OP_NAMES = Object.keys(createOps({} as AgentBackend));
