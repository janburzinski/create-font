/**
 * Web fonts and families: the Brotli encoder round-trips, every preset's WOFF2 holds exactly the
 * .otf's tables (head: flag bit 11 and a checksum for the rebuilt font), the WOFF2 header and table
 * directory follow the spec, and a family zip holds style-linked fonts with unique names.
 * Writes the files to OUT for OTS / fontTools checks.
 * Usage: bun scripts/checks/webfont-check.ts [out-dir]   (default: <system temp>/webfont-check)
 */
import assert from "node:assert/strict";
import { brotliDecompressSync, inflateRawSync } from "node:zlib";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { newDoc } from "../../src/lib/font/doc";
import { buildFont } from "../../src/lib/export/otf";
import { PRESETS } from "../../src/constants/defaults";
import { brotliCompress } from "../../src/lib/export/brotli";
import { compressFont } from "../../worker/utils/font-compression";
import { woff2 } from "../../src/lib/export/woff2";
import { crc32, zip } from "../../src/lib/export/zip";
import { buildFiles, cssString, familyMember, familyMembers, fontFaceCss, penPlans } from "../../src/lib/export/webfont";
import { buildFamilyZip } from "../../src/lib/export/webfont-export";
import type { ExportRequest } from "../../src/types/export-worker";
import { fontNames } from "../../src/lib/font/font-info";
import { counters, middleGaps, rasterize, stemAt } from "../lib/glyph-raster";
import { FAMILY_WEIGHTS } from "../../src/constants/export";

const OUT = (process.argv[2] ?? join(tmpdir(), "webfont-check")).replace(/\/$/, "") + "/";
mkdirSync(OUT, { recursive: true });
let checks = 0;
const check = (ok: boolean, what: string) => { assert.ok(ok, what); checks++; };

// ---- Brotli -----------------------------------------------------------------------------
const random = new Uint8Array(20000);
for (let i = 0, x = 1; i < random.length; i++) { x = Math.imul(x, 1103515245) + 12345; random[i] = x >>> 24; }
const samples: [string, Uint8Array, number[]?][] = [
  ["empty", new Uint8Array(0)],
  ["one byte", Uint8Array.of(7)],
  ["two bytes", Uint8Array.of(0, 255)],
  ["zeros", new Uint8Array(300000)],
  ["random", random],
  ["text", new TextEncoder().encode("The quick brown fox jumps over the lazy dog. ".repeat(500))],
  ["parts", Uint8Array.from({ length: 50000 }, (_, i) => (i < 20000 ? i % 7 : i < 30000 ? (i * 31) & 255 : 65)), [20000, 30000, 29999, 0, 50000]],
  ["long match over a boundary", new Uint8Array(40000).map((_, i) => (i % 1000) & 255), [12345]],
];
for (const [name, data, boundaries] of samples) {
  const packed = brotliCompress(data, { boundaries });
  check(Buffer.compare(brotliDecompressSync(packed), Buffer.from(data)) === 0, `brotli round trip: ${name}`);
}

// ---- WOFF2 ------------------------------------------------------------------------------
function tablesOf(font: Uint8Array) {
  const v = new DataView(font.buffer, font.byteOffset, font.byteLength);
  const out = new Map<string, Uint8Array>();
  for (let i = 0; i < v.getUint16(4); i++) {
    const at = 12 + i * 16;
    out.set(String.fromCharCode(...font.subarray(at, at + 4)), font.subarray(v.getUint32(at + 8), v.getUint32(at + 8) + v.getUint32(at + 12)));
  }
  return out;
}

const KNOWN = ["cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm", "glyf", "loca", "prep", "CFF "];
function readWoff2(file: Uint8Array) {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  check(v.getUint32(0) === 0x774f4632, "signature wOF2");
  check(v.getUint32(4) === 0x4f54544f, "flavor OTTO");
  check(v.getUint32(8) === file.length && file.length % 4 === 0, "length is the file size, padded to 4");
  check(v.getUint16(14) === 0, "reserved is 0");
  for (const at of [28, 32, 36, 40, 44]) check(v.getUint32(at) === 0, "no metadata or private block");
  const count = v.getUint16(12);
  let at = 48;
  const dir: { tag: string; length: number }[] = [];
  const uint128 = () => {
    let value = 0;
    for (let k = 0; k < 5; k++) {
      const b = file[at++];
      check(!(k === 0 && b === 0x80), "UIntBase128 has no leading zeros");
      value = value * 128 + (b & 0x7f);
      if (!(b & 0x80)) return value;
    }
    throw new Error("UIntBase128 longer than 5 bytes");
  };
  for (let i = 0; i < count; i++) {
    const flags = file[at++];
    check(flags >> 6 === 0, "null transform for every table");
    const known = flags & 0x3f;
    const tag = known === 63 ? String.fromCharCode(...file.subarray(at, (at += 4))) : known === 13 ? "CFF " : known === 27 ? "GPOS" : KNOWN[known];
    check(!!tag && tag !== "glyf" && tag !== "loca", "known tag");
    dir.push({ tag, length: uint128() });
  }
  const compressed = v.getUint32(20);
  const stream = new Uint8Array(brotliDecompressSync(file.subarray(at, at + compressed)));
  check(at + compressed <= file.length && file.length - (at + compressed) < 4, "only padding after the stream");
  check(stream.length === dir.reduce((a, d) => a + d.length, 0), "stream holds the tables back to back");
  check(v.getUint32(16) === 12 + 16 * count + dir.reduce((a, d) => a + ((d.length + 3) & ~3), 0), "totalSfntSize is the rebuilt font's size");
  check(dir.every((d, i) => i === 0 || dir[i - 1].tag < d.tag), "tables sorted by tag");
  const tables = new Map<string, Uint8Array>();
  let offset = 0;
  for (const d of dir) { tables.set(d.tag, stream.subarray(offset, offset + d.length)); offset += d.length; }
  return { tables, version: [v.getUint16(24), v.getUint16(26)] };
}

/** The sfnt a WOFF2 decoder rebuilds from these tables, to check the head checksum. */
function rebuild(tables: Map<string, Uint8Array>) {
  const tags = [...tables.keys()];
  const n = tags.length;
  const size = 12 + 16 * n + tags.reduce((a, t) => a + ((tables.get(t)!.length + 3) & ~3), 0);
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  const power = 2 ** Math.floor(Math.log2(n));
  v.setUint32(0, 0x4f54544f); v.setUint16(4, n); v.setUint16(6, power * 16); v.setUint16(8, Math.log2(power)); v.setUint16(10, n * 16 - power * 16);
  let offset = 12 + 16 * n;
  tags.forEach((t, i) => {
    const data = tables.get(t)!;
    let sum = 0;
    const padded = new Uint8Array((data.length + 3) & ~3); padded.set(data);
    const pv = new DataView(padded.buffer);
    for (let k = 0; k < padded.length; k += 4) sum = (sum + pv.getUint32(k)) >>> 0;
    if (t === "head") sum = (sum - pv.getUint32(8)) >>> 0;
    for (let k = 0; k < 4; k++) out[12 + i * 16 + k] = t.charCodeAt(k);
    v.setUint32(12 + i * 16 + 4, sum); v.setUint32(12 + i * 16 + 8, offset); v.setUint32(12 + i * 16 + 12, data.length);
    out.set(data, offset);
    offset += padded.length;
  });
  let total = 0;
  for (let k = 0; k < out.length; k += 4) total = (total + v.getUint32(k)) >>> 0;
  return total;
}

const sizes: string[] = [];
for (const preset of ["Geometric", "Broad nib", "Black", "Hairline"]) {
  const doc = newDoc("Check " + preset, "template");
  Object.assign(doc.params, PRESETS.find((p) => p.name === preset)!.params);
  const otf = new Uint8Array(buildFont(doc));
  const t = performance.now();
  const web = woff2(otf.buffer as ArrayBuffer);
  const ms = performance.now() - t;
  const { tables, version } = readWoff2(web);
  let compressed = false;
  const native = readWoff2(woff2(otf.buffer as ArrayBuffer, (stream) => {
    compressed = true;
    return compressFont(stream);
  }));
  check(compressed, "WOFF2 uses the supplied compressor");
  assert.deepEqual(native.tables, tables, `${preset}: server and browser decode to identical tables`);
  assert.deepEqual(native.version, version);
  const original = tablesOf(otf);
  check([...original.keys()].sort().join() === [...tables.keys()].join(), `${preset}: same tables`);
  for (const [tag, data] of original) {
    const got = tables.get(tag)!;
    if (tag !== "head") { check(Buffer.compare(Buffer.from(got), Buffer.from(data)) === 0, `${preset}: ${tag} identical`); continue; }
    const a = Buffer.from(got), b = Buffer.from(data);
    check(a.readUInt16BE(16) === (b.readUInt16BE(16) | 0x800), `${preset}: head flags gain bit 11`);
    for (const [from, to] of [[0, 8], [12, 16], [18, 54]]) check(Buffer.compare(a.subarray(from, to), b.subarray(from, to)) === 0, `${preset}: rest of head unchanged`);
    check(version[0] === a.readUInt16BE(4) && version[1] === a.readUInt16BE(6), `${preset}: WOFF2 version is the font revision`);
  }
  check(rebuild(tables) === 0xb1b0afba, `${preset}: checkSumAdjustment fits the rebuilt font`);
  const name = preset.replace(" ", "");
  await Bun.write(OUT + name + ".otf", otf);
  await Bun.write(OUT + name + ".woff2", web);
  sizes.push(`${preset}: ${otf.length} → ${web.length} bytes (${Math.round(100 - (web.length / otf.length) * 100)}% smaller, ${ms.toFixed(0)} ms)`);
}

// ---- family ----------------------------------------------------------------------------------
function names(font: Uint8Array) {
  const name = tablesOf(font).get("name")!;
  const v = new DataView(name.buffer, name.byteOffset, name.byteLength);
  const count = v.getUint16(2), storage = v.getUint16(4);
  const out = new Map<number, string>();
  for (let i = 0; i < count; i++) {
    const at = 6 + i * 12;
    if (v.getUint16(at) !== 3) continue;
    const id = v.getUint16(at + 6), length = v.getUint16(at + 8), offset = v.getUint16(at + 10);
    let s = "";
    for (let k = 0; k < length; k += 2) s += String.fromCharCode(v.getUint16(storage + offset + k));
    out.set(id, s);
  }
  return out;
}

const doc = newDoc("Family Check", "template");
doc.info = { designer: "Check" };
const members = familyMembers(doc, { weights: [100, 300, 400, 700, 900], italic: true });
check(members.length === 10, "five weights with italics are ten styles");
check(familyMember(doc, 400, false).params.weight === doc.params.weight, "the base weight keeps its pen");
check(members.every((m, i) => i === 0 || m.params.weight >= members[i - 1].params.weight), "heavier styles get a wider pen");
const built = members.map((m) => buildFiles(m, ["otf", "woff2"]));
const css = fontFaceCss(built, ["otf", "woff2"]);
const archive = await zip([...built.flatMap((f) => [{ name: f.base + ".otf", data: f.otf! }, { name: f.base + ".woff2", data: f.woff2! }]), { name: "FamilyCheck.css", data: new TextEncoder().encode(css) }]);
await Bun.write(OUT + "FamilyCheck.zip", archive);

// read the zip back through its central directory
const zv = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
const end = archive.length - 22;
check(zv.getUint32(end, true) === 0x06054b50, "zip end record");
const entries = new Map<string, Uint8Array>();
for (let i = 0, at = zv.getUint32(end + 16, true); i < zv.getUint16(end + 10, true); i++) {
  check(zv.getUint32(at, true) === 0x02014b50, "central directory record");
  const method = zv.getUint16(at + 10, true), crc = zv.getUint32(at + 16, true), size = zv.getUint32(at + 20, true), nameLength = zv.getUint16(at + 28, true), local = zv.getUint32(at + 42, true);
  const name = new TextDecoder().decode(archive.subarray(at + 46, at + 46 + nameLength));
  const start = local + 30 + zv.getUint16(local + 26, true) + zv.getUint16(local + 28, true);
  const body = archive.subarray(start, start + size);
  const data = method === 8 ? new Uint8Array(inflateRawSync(body)) : body;
  check(crc32(data) === crc && data.length === zv.getUint32(at + 24, true), `${name}: CRC and size`);
  entries.set(name, data);
  at += 46 + nameLength;
}
check(entries.size === 21, "ten .otf, ten .woff2 and the CSS");

const postScripts = new Set<string>();
for (const f of built) {
  const font = entries.get(f.base + ".otf")!;
  const n = names(font), t = tablesOf(font);
  const os2 = new DataView(t.get("OS/2")!.buffer, t.get("OS/2")!.byteOffset), head = new DataView(t.get("head")!.buffer, t.get("head")!.byteOffset), post = new DataView(t.get("post")!.buffer, t.get("post")!.byteOffset);
  const { weight, italic } = f.names;
  const ribbi = weight === 400 || weight === 700;
  const fsSelection = os2.getUint16(62), macStyle = head.getUint16(44), angle = post.getInt32(4) / 65536;
  check(os2.getUint16(4) === weight, `${f.base}: usWeightClass ${weight}`);
  check(!!(fsSelection & 1) === italic && !!(fsSelection & 32) === (weight === 700) && !!(fsSelection & 64) === (!italic && weight !== 700), `${f.base}: fsSelection italic/bold/regular`);
  check(!!(macStyle & 2) === italic && !!(macStyle & 1) === (weight === 700), `${f.base}: macStyle`);
  check(italic ? Math.abs(angle + 10) < 0.01 : angle === 0, `${f.base}: italic angle`);
  check(n.get(6) === f.base && !postScripts.has(f.base), `${f.base}: unique PostScript name`);
  postScripts.add(f.base);
  if (ribbi) {
    check(n.get(1) === "Family Check" && n.get(2) === (weight === 700 ? (italic ? "Bold Italic" : "Bold") : italic ? "Italic" : "Regular") && !n.has(16), `${f.base}: style-linked as ${n.get(2)}`);
  } else {
    check(n.get(16) === "Family Check" && n.get(17) === f.names.style && n.get(1) === `Family Check ${f.names.style.replace(/ Italic$/, "")}` && n.get(2) === (italic ? "Italic" : "Regular"), `${f.base}: typographic family ${n.get(16)} › ${n.get(17)}`);
  }
  check(Buffer.compare(Buffer.from(readWoff2(entries.get(f.base + ".woff2")!).tables.get("CFF ")!), Buffer.from(t.get("CFF ")!)) === 0, `${f.base}: woff2 matches the otf`);
  check(css.includes(`url("${f.base}.woff2") format("woff2")`) && css.includes(`url("${f.base}.otf") format("opentype")`), `${f.base}: in the CSS`);
}
check((css.match(/@font-face/g) ?? []).length === 10 && (css.match(/font-style: italic/g) ?? []).length === 5 && css.includes("font-weight: 900;") && css.includes("font-display: swap;"), "one @font-face per style");
check(fontNames(members[0]).family === "Family Check", "family name kept");

// a custom style name joins the family name, and the weights link inside it
const condensed = newDoc("Family Check", "template");
condensed.info = { style: "Light Condensed" };
const cNames = [700, 300].map((w) => fontNames(familyMember(condensed, w, false)));
check(cNames[0].family === "Family Check Condensed" && cNames[0].legacyFamily === "Family Check Condensed" && cNames[0].legacyStyle === "Bold" && !cNames[0].typographic, "Condensed Bold is style-linked inside Family Check Condensed");
check(cNames[1].family === "Family Check Condensed" && cNames[1].legacyFamily === "Family Check Condensed Light" && cNames[1].postScript === "FamilyCheckCondensed-Light", "Condensed Light is a typographic member");

// ---- names in CSS stay inside their strings ---------------------------------------------------------
/** The CSS with every quoted string and comment removed, i.e. what a parser would read as rules. */
const bare = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/"(?:[^"\\\n]|\\[\s\S])*"/g, '""');
for (const family of ["a*/@import url(x);/*", 'Quote"Name', "Back\\slash", "Line\nBreak", "Tab\tand\u0000nul", "</style><b>"]) {
  const names = { ...fontNames(newDoc("x", "template")), family };
  const css = fontFaceCss([{ names, base: "X-Regular", unicodeRange: "U+0020-007E" }], ["woff2", "otf"]);
  const rules = bare(css);
  check(!/[\n\r]/.test(cssString(family).slice(1, -1)) && !/\u0000/.test(cssString(family)), `${JSON.stringify(family)}: no raw newline or NUL in the string`);
  check(!rules.includes("@import") && !rules.includes("*/") && (rules.match(/@font-face/g) ?? []).length === 1 && (rules.match(/[{}]/g) ?? []).length === 2, `${JSON.stringify(family)}: stays inside the font-family string`);
  check(!css.slice(0, css.indexOf("*/")).includes(family), `${JSON.stringify(family)}: not in the comment`);
  // the string reads back as the name (control characters as hex escapes)
  const quoted = css.match(/font-family: ("(?:[^"\\\n]|\\[\s\S])*")/)![1];
  const back = quoted.slice(1, -1).replace(/\\([0-9a-f]{1,6}) ?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/\\(.)/g, "$1");
  check(back === family.replace(/\u0000/g, "\uFFFD"), `${JSON.stringify(family)}: reads back unchanged`);
}

// ---- a worker that fails mid-family doesn't hang the export -------------------------------------------
{
  let posted = 0, created = 0;
  /** Answers like the export worker after a moment, except the second request, which fails the worker. */
  class FlakyWorker extends EventTarget {
    private stopped = false;
    constructor() { super(); created++; }
    postMessage(request: ExportRequest) {
      const n = posted++;
      setTimeout(() => {
        if (this.stopped) return;
        if (n === 1) this.dispatchEvent(new Event("error"));
        else this.dispatchEvent(new MessageEvent("message", { data: { id: request.id, font: buildFiles(request.doc, request.formats) } }));
      }, n === 1 ? 5 : 400);
    }
    terminate() { this.stopped = true; }
  }
  const flakyDoc = newDoc("Flaky", "template");
  const started = performance.now();
  const result = await Promise.race([
    buildFamilyZip(flakyDoc, { weights: [300, 400, 700], italic: true, formats: ["woff2"], css: true }, undefined, undefined, () => new FlakyWorker() as unknown as Worker),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 60000)),
  ]);
  console.log(`flaky worker: ${result ? "finished" : "hung"} with ${created} worker(s) in ${Math.round(performance.now() - started)} ms`);
  check(!!result && result.fonts.length === 6 && result.fonts.every((f) => f?.woff2?.length), `a worker failing mid-family: the export still finishes with all 6 styles (${created} worker(s), ${Math.round(performance.now() - started)} ms)`);
}

// ---- every weight keeps its counters open ------------------------------------------------------
// Each counter (background enclosed by ink at 200 px to the em) is compared with the same counter in the
// family's Regular; open shapes like s are measured by the white between their strokes down the middle.
const COUNTER_CHARS = [..."esag8B0R"];
const LEAST: Record<number, number> = { 500: 0.75, 600: 0.65, 700: 0.55, 800: 0.45, 900: 0.35 };
const counterReport: string[] = [];
for (const preset of ["Geometric", "Broad nib", "Black", "Squarish"]) {
  const base = newDoc("Counter " + preset, "template");
  Object.assign(base.params, PRESETS.find((p) => p.name === preset)!.params);
  const plans = penPlans(base);
  const baseWeight = fontNames(base).weight;
  const available = FAMILY_WEIGHTS.filter((w) => plans[w].available);
  check(available.includes(400) && available.includes(baseWeight), `${preset}: Regular and its own weight are offered`);
  const row: string[] = [];
  for (const italic of [false, true]) {
    const regular = familyMember(base, 400, italic, 10, plans);
    const shapes = (d: typeof base) => Object.fromEntries(COUNTER_CHARS.map((ch) => {
      const r = rasterize(d, ch)!;
      return [ch, { holes: counters(r), gaps: middleGaps(r) }];
    }));
    const ref = shapes(regular);
    let lastStem = 0, lastStemI = 0;
    for (const w of available) {
      const member = familyMember(base, w, italic, 10, plans);
      const got = shapes(member);
      let least = Infinity, where = "";
      for (const ch of COUNTER_CHARS) {
        const a = ref[ch], b = got[ch];
        // the font's own weight is the user's drawing: measured, but not held to the thresholds
        if (w !== baseWeight) {
          check(b.holes.length === a.holes.length, `${preset} ${w}${italic ? " italic" : ""}: ${ch} keeps its ${a.holes.length} counter(s), has ${b.holes.length}`);
          if (!a.holes.length) check(b.gaps.length === a.gaps.length, `${preset} ${w}${italic ? " italic" : ""}: ${ch} keeps its openings`);
        }
        if (a.holes.length !== b.holes.length) { least = 0; where = `${ch} has ${b.holes.length} counters, Regular ${a.holes.length}`; continue; }
        const ratios = a.holes.length ? b.holes.map((h, i) => h.area / (a.holes[i]?.area ?? Infinity)) : b.gaps.map((g, i) => g / (a.gaps[i] ?? Infinity));
        for (const r of ratios) if (r < least) { least = r; where = ch; }
      }
      if (w !== baseWeight && LEAST[w]) check(least >= LEAST[w], `${preset} ${w}${italic ? " italic" : ""}: smallest counter ${Math.round(least * 100)}% of Regular's (${where}), needs ${LEAST[w] * 100}%`);
      if (!italic) row.push(`${w}${w === baseWeight ? "*" : ""} ${least ? Math.round(least * 100) + "%" : `(${where})`}`);
      const stem = stemAt(member, "l", member.metrics.xHeight / 2), stemI = stemAt(member, "i", member.metrics.xHeight * 0.4);
      check(stem > lastStem + 2 && stemI > lastStemI + 2, `${preset} ${w}${italic ? " italic" : ""}: stems of l and i grow with the weight (${stem.toFixed(0)}, ${stemI.toFixed(0)})`);
      lastStem = stem;
      lastStemI = stemI;
    }
  }
  counterReport.push(`${preset} (own weight ${baseWeight}*; offers ${available[0]}–${available.at(-1)}): ${row.join(", ")}`);
}

console.log(sizes.join("\n"));
console.log("smallest counter vs Regular, upright:\n  " + counterReport.join("\n  "));
console.log(`family: ${built.map((f) => f.base).join(", ")} · zip ${archive.length} bytes`);
console.log(`webfont-check: ${checks} checks passed; files in ${OUT}`);