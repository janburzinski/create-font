/**
 * The font file's own tables, written here rather than by opentype.js, which gets several wrong:
 * names (ASCII PostScript names, all name IDs), OS/2 (weight, style flags, typo metrics, code pages),
 * hhea (line height, caret), head, post (italic angle, underline), and the CFF table's top and
 * private dictionaries (names, bounding box, hinting zones).
 */

class Bytes {
  private parts: number[] = [];
  u8(v: number) { this.parts.push(v & 0xff); return this; }
  u16(v: number) { return this.u8(v >> 8).u8(v); }
  i16(v: number) { return this.u16(v < 0 ? v + 0x10000 : v); }
  u32(v: number) { return this.u16(Math.floor(v / 0x10000) & 0xffff).u16(v & 0xffff); }
  raw(b: ArrayLike<number>) { for (let i = 0; i < b.length; i++) this.parts.push(b[i]); return this; }
  get length() { return this.parts.length; }
  done() { return Uint8Array.from(this.parts); }
}

const fixed = (v: number) => Math.round(v * 65536) >>> 0;

/** name table format 0: Windows Unicode English records only. */
export function makeName(records: Map<number, string>): Uint8Array {
  const ids = [...records.keys()].sort((a, b) => a - b);
  const strings: Uint8Array[] = ids.map((id) => {
    const s = records.get(id)!;
    const out = new Uint8Array(s.length * 2);
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); out[i * 2] = c >> 8; out[i * 2 + 1] = c & 0xff; }
    return out;
  });
  const w = new Bytes().u16(0).u16(ids.length).u16(6 + ids.length * 12);
  let offset = 0;
  ids.forEach((id, i) => {
    w.u16(3).u16(1).u16(0x409).u16(id).u16(strings[i].length).u16(offset);
    offset += strings[i].length;
  });
  for (const s of strings) w.raw(s);
  return w.done();
}

export interface Measured {
  xMin: number; yMin: number; xMax: number; yMax: number;
  advanceMax: number; minLsb: number; minRsb: number; maxExtent: number;
}

export interface Vertical {
  typoAscender: number; typoDescender: number; lineGap: number;
  hheaAscender: number; hheaDescender: number;
  winAscent: number; winDescent: number;
}

/**
 * Line spacing that's the same everywhere: typo metrics (used, flag 7) with a gap for a 1.2 line,
 * hhea with that gap folded in (Mac), and Windows bounds covering every glyph so nothing is clipped.
 */
export function verticalMetrics(upm: number, ascender: number, descender: number, m: Measured): Vertical {
  const span = ascender - descender;
  const lineGap = Math.max(0, Math.round(upm * 1.2 - span));
  const top = Math.round((lineGap * ascender) / span);
  const hheaAscender = ascender + top, hheaDescender = descender - (lineGap - top);
  return {
    typoAscender: ascender, typoDescender: descender, lineGap, hheaAscender, hheaDescender,
    winAscent: Math.max(m.yMax, hheaAscender), winDescent: Math.max(-m.yMin, -hheaDescender, 0),
  };
}

export function patchOS2(os2: Uint8Array, o: {
  weight: number; width: number; fsType: number; italic: boolean; bold: boolean; regular: boolean;
  upm: number; xHeight: number; capHeight: number; vertical: Vertical; underlineThickness: number;
  slantTan: number; vendor: string; codePages: [number, number]; maxContext: number;
}): Uint8Array {
  const out = os2.slice();
  const v = new DataView(out.buffer);
  const u = (at: number, x: number) => v.setUint16(at, x);
  const s = (at: number, x: number) => v.setInt16(at, Math.round(x));
  u(0, 4);
  u(4, o.weight);
  u(6, o.width);
  u(8, o.fsType);
  const sub = Math.round(o.upm * 0.65), subY = Math.round(o.upm * 0.075), supY = Math.round(o.upm * 0.35);
  s(10, sub); s(12, sub); s(14, -subY * o.slantTan); s(16, subY);
  s(18, sub); s(20, sub); s(22, supY * o.slantTan); s(24, supY);
  s(26, o.underlineThickness); s(28, Math.round(o.xHeight * 0.55));
  s(30, 0);
  const panoseWeight = Math.min(11, Math.max(2, o.weight / 100 + 1));
  out.set([2, 0, panoseWeight, 0, 0, 0, 0, 0, 0, 0], 32);
  for (let i = 0; i < 4; i++) out[58 + i] = o.vendor.charCodeAt(i);
  u(62, (o.italic ? 1 : 0) | (o.bold ? 32 : 0) | (o.regular ? 64 : 0) | 128);
  s(68, o.vertical.typoAscender); s(70, o.vertical.typoDescender); s(72, o.vertical.lineGap);
  u(74, o.vertical.winAscent); u(76, o.vertical.winDescent);
  v.setUint32(78, o.codePages[0] >>> 0); v.setUint32(82, o.codePages[1] >>> 0);
  s(86, o.xHeight); s(88, o.capHeight);
  u(90, 0); u(92, 32); u(94, o.maxContext);
  return out;
}

export function patchHhea(hhea: Uint8Array, vertical: Vertical, m: Measured, slantTan: number): Uint8Array {
  const out = hhea.slice();
  const v = new DataView(out.buffer);
  v.setInt16(4, vertical.hheaAscender); v.setInt16(6, vertical.hheaDescender); v.setInt16(8, 0);
  v.setUint16(10, m.advanceMax); v.setInt16(12, m.minLsb); v.setInt16(14, m.minRsb); v.setInt16(16, m.maxExtent);
  // the text cursor leans with italics
  v.setInt16(18, 1000); v.setInt16(20, Math.round(1000 * slantTan)); v.setInt16(22, 0);
  return out;
}

export function patchHead(head: Uint8Array, revision: number, m: Measured, bold: boolean, italic: boolean): Uint8Array {
  const out = head.slice();
  const v = new DataView(out.buffer);
  v.setUint32(4, fixed(revision));
  v.setInt16(36, m.xMin); v.setInt16(38, m.yMin); v.setInt16(40, m.xMax); v.setInt16(42, m.yMax);
  v.setUint16(44, (bold ? 1 : 0) | (italic ? 2 : 0));
  return out;
}

export function patchPost(post: Uint8Array, italicAngle: number, underlinePosition: number, underlineThickness: number): Uint8Array {
  const out = post.slice();
  const v = new DataView(out.buffer);
  v.setInt32(4, Math.round(italicAngle * 65536));
  v.setInt16(8, underlinePosition); v.setInt16(10, underlineThickness);
  return out;
}

// ---- CFF --------------------------------------------------------------------------------------

interface Index { items: Uint8Array[]; end: number }

function readIndex(b: Uint8Array, at: number): Index {
  const count = (b[at] << 8) | b[at + 1];
  if (!count) return { items: [], end: at + 2 };
  const size = b[at + 2];
  const off = (i: number) => { let x = 0; for (let k = 0; k < size; k++) x = x * 256 + b[at + 3 + i * size + k]; return x; };
  const data = at + 3 + (count + 1) * size - 1;
  const items: Uint8Array[] = [];
  for (let i = 0; i < count; i++) items.push(b.slice(data + off(i), data + off(i + 1)));
  return { items, end: data + off(count) };
}

function writeIndex(items: Uint8Array[]): Uint8Array {
  const w = new Bytes().u16(items.length);
  if (!items.length) return w.done();
  const total = items.reduce((n, i) => n + i.length, 0) + 1;
  const size = total < 0x100 ? 1 : total < 0x10000 ? 2 : total < 0x1000000 ? 3 : 4;
  w.u8(size);
  let offset = 1;
  const put = (x: number) => { for (let k = size - 1; k >= 0; k--) w.u8(Math.floor(x / 256 ** k) & 0xff); };
  put(offset);
  for (const item of items) { offset += item.length; put(offset); }
  for (const item of items) w.raw(item);
  return w.done();
}

/** One DICT entry: its operator (12 x as 1200 + x) and operands, kept as their original bytes. */
interface Entry { op: number; operands: Uint8Array[] }

function readDict(b: Uint8Array): Entry[] {
  const entries: Entry[] = [];
  let operands: Uint8Array[] = [];
  let i = 0;
  while (i < b.length) {
    const b0 = b[i];
    if (b0 <= 21) {
      const op = b0 === 12 ? 1200 + b[i + 1] : b0;
      i += b0 === 12 ? 2 : 1;
      entries.push({ op, operands });
      operands = [];
      continue;
    }
    const start = i;
    if (b0 === 28) i += 3;
    else if (b0 === 29) i += 5;
    else if (b0 === 30) { i++; while (i < b.length) { const n = b[i++]; if ((n & 0x0f) === 0x0f || (n >> 4) === 0x0f) break; } }
    else if (b0 >= 32 && b0 <= 246) i += 1;
    else i += 2;
    operands.push(b.slice(start, i));
  }
  return entries;
}

function num(x: number): Uint8Array {
  if (Number.isInteger(x)) {
    if (x >= -107 && x <= 107) return Uint8Array.of(x + 139);
    if (x >= 108 && x <= 1131) { const y = x - 108; return Uint8Array.of((y >> 8) + 247, y & 0xff); }
    if (x >= -1131 && x <= -108) { const y = -x - 108; return Uint8Array.of((y >> 8) + 251, y & 0xff); }
    if (x >= -32768 && x <= 32767) return Uint8Array.of(28, (x >> 8) & 0xff, x & 0xff);
    return int5(x);
  }
  // real: nibbles of the decimal form
  const text = String(Math.round(x * 1000) / 1000);
  const nibbles: number[] = [];
  for (const c of text) nibbles.push(c === "." ? 0xa : c === "-" ? 0xe : Number(c));
  nibbles.push(0xf);
  if (nibbles.length % 2) nibbles.push(0xf);
  const out = [30];
  for (let k = 0; k < nibbles.length; k += 2) out.push((nibbles[k] << 4) | nibbles[k + 1]);
  return Uint8Array.from(out);
}

/** Always 5 bytes, so offsets can be filled in after the layout is known. */
const int5 = (x: number) => Uint8Array.of(29, (x >>> 24) & 0xff, (x >>> 16) & 0xff, (x >>> 8) & 0xff, x & 0xff);

function writeDict(entries: Entry[]): Uint8Array {
  const w = new Bytes();
  for (const e of entries) {
    for (const o of e.operands) w.raw(o);
    if (e.op >= 1200) w.u8(12).u8(e.op - 1200);
    else w.u8(e.op);
  }
  return w.done();
}

const operandValue = (o: Uint8Array): number => {
  const b0 = o[0];
  if (b0 >= 32 && b0 <= 246) return b0 - 139;
  if (b0 >= 247 && b0 <= 250) return (b0 - 247) * 256 + o[1] + 108;
  if (b0 >= 251 && b0 <= 254) return -(b0 - 251) * 256 - o[1] - 108;
  if (b0 === 28) return ((o[1] << 24) >> 16) | o[2];
  if (b0 === 29) return (o[1] << 24) | (o[2] << 16) | (o[3] << 8) | o[4];
  return 0;
};

/** Blue zones as CFF wants them: pairs of bottom/top, deltas from the previous value. */
function deltas(values: number[]) {
  return values.map((v, i) => num(Math.round(v - (i ? values[i - 1] : 0))));
}

export interface CffInfo {
  postScript: string; fullName: string; family: string; weightName: string; notice?: string;
  bbox: [number, number, number, number]; italicAngle: number; underlinePosition: number; underlineThickness: number;
  blues: number[]; otherBlues: number[]; stdHW: number; stdVW: number;
}

/**
 * Rewrites the CFF table's name and top dictionary (names, bounding box, italic angle, underline)
 * and gives it a private dictionary with hinting zones. Glyph data is copied unchanged; offsets
 * into it are shifted by however much the parts before it grew.
 */
export function patchCff(cff: Uint8Array, info: CffInfo): Uint8Array {
  const hdrSize = cff[2];
  const names = readIndex(cff, hdrSize);
  const tops = readIndex(cff, names.end);
  const strings = readIndex(cff, tops.end);
  const gsubrs = readIndex(cff, strings.end);
  const rest = cff.slice(gsubrs.end);
  const enc = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0x7f);
  const newStrings = [...strings.items];
  const sid = (s: string) => { newStrings.push(enc(s)); return num(390 + newStrings.length); };
  const old = readDict(tops.items[0]);
  const get = (op: number) => old.find((e) => e.op === op);
  const keep = (op: number) => get(op) ? [get(op)!] : [];
  const charset = get(15) ? operandValue(get(15)!.operands[0]) : 0;
  const charStrings = operandValue(get(17)!.operands[0]);
  const top: Entry[] = [
    ...keep(0),
    ...(info.notice ? [{ op: 1, operands: [sid(info.notice.slice(0, 500))] }] : []),
    { op: 2, operands: [sid(info.fullName)] },
    { op: 3, operands: [sid(info.family)] },
    { op: 4, operands: [sid(info.weightName)] },
    { op: 1202, operands: [num(info.italicAngle)] },
    { op: 1203, operands: [num(info.underlinePosition)] },
    { op: 1204, operands: [num(info.underlineThickness)] },
    ...keep(1207),
    { op: 5, operands: info.bbox.map((x) => num(Math.round(x))) },
    { op: 15, operands: [int5(0)] },
    { op: 17, operands: [int5(0)] },
    { op: 18, operands: [int5(0), int5(0)] },
  ];
  const priv = writeDict([
    ...(info.blues.length ? [{ op: 6, operands: deltas(info.blues) }] : []),
    ...(info.otherBlues.length ? [{ op: 7, operands: deltas(info.otherBlues) }] : []),
    { op: 10, operands: [num(Math.round(info.stdHW))] },
    { op: 11, operands: [num(Math.round(info.stdVW))] },
    { op: 20, operands: [num(0)] },
    { op: 21, operands: [num(0)] },
  ]);
  const header = cff.slice(0, hdrSize);
  const nameIndex = writeIndex([enc(info.postScript)]);
  const stringIndex = writeIndex(newStrings);
  const gsubrIndex = cff.slice(strings.end, gsubrs.end);
  const topSize = writeIndex([writeDict(top)]).length;
  const restStart = header.length + nameIndex.length + topSize + stringIndex.length + gsubrIndex.length;
  const shift = restStart - gsubrs.end;
  const set = (op: number, values: number[]) => { top.find((e) => e.op === op)!.operands = values.map(int5); };
  set(15, [charset ? charset + shift : 0]);
  set(17, [charStrings + shift]);
  set(18, [priv.length, restStart + rest.length]);
  const topIndex = writeIndex([writeDict(top)]);
  return new Bytes().raw(header).raw(nameIndex).raw(topIndex).raw(stringIndex).raw(gsubrIndex).raw(rest).raw(priv).done();
}

/** The font file rebuilt with tables replaced (or removed, with null), checksums recomputed. */
export function replaceTables(font: ArrayBuffer, replace: Record<string, Uint8Array | null>): ArrayBuffer {
  const view = new DataView(font);
  const bytes = new Uint8Array(font);
  const count = view.getUint16(4);
  const tables = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    const t = String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
    tables.set(t, bytes.slice(view.getUint32(at + 8), view.getUint32(at + 8) + view.getUint32(at + 12)));
  }
  for (const [tag, data] of Object.entries(replace)) {
    if (data) tables.set(tag, data);
    else tables.delete(tag);
  }
  const tags = [...tables.keys()].sort();
  const head = tables.get("head");
  if (head) head.set([0, 0, 0, 0], 8);
  const n = tags.length;
  const power = 2 ** Math.floor(Math.log2(n));
  const w = new Bytes().u32(view.getUint32(0)).u16(n).u16(power * 16).u16(Math.log2(power)).u16(n * 16 - power * 16);
  let offset = 12 + n * 16;
  const sum = (data: Uint8Array) => {
    let s = 0;
    for (let i = 0; i < data.length; i += 4) s = (s + (((data[i] ?? 0) << 24) | ((data[i + 1] ?? 0) << 16) | ((data[i + 2] ?? 0) << 8) | (data[i + 3] ?? 0))) >>> 0;
    return s;
  };
  for (const t of tags) {
    const data = tables.get(t)!;
    w.raw(Uint8Array.from(t, (c) => c.charCodeAt(0))).u32(sum(data)).u32(offset).u32(data.length);
    offset += data.length + ((4 - (data.length % 4)) % 4);
  }
  for (const t of tags) {
    const data = tables.get(t)!;
    w.raw(data).raw(new Uint8Array((4 - (data.length % 4)) % 4));
  }
  const file = w.done();
  if (head) {
    const at = new DataView(file.buffer).getUint32(12 + tags.indexOf("head") * 16 + 8);
    new DataView(file.buffer).setUint32(at + 8, (0xb1b0afba - sum(file)) >>> 0);
  }
  return file.buffer;
}
