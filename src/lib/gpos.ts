/**
 * A minimal GPOS table with one class-based pair adjustment (the "kern" feature), and the code to
 * add it to an OpenType file. opentype.js reads kerning but can't write it.
 */

class Writer {
  private bytes: number[] = [];
  get length() {
    return this.bytes.length;
  }
  u16(v: number) {
    this.bytes.push((v >> 8) & 0xff, v & 0xff);
    return this;
  }
  i16(v: number) {
    return this.u16(v < 0 ? v + 0x10000 : v);
  }
  u32(v: number) {
    this.bytes.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
    return this;
  }
  tag(t: string) {
    for (let i = 0; i < 4; i++) this.bytes.push(t.charCodeAt(i));
    return this;
  }
  append(other: Writer | Uint8Array) {
    for (const b of other instanceof Writer ? other.bytes : other) this.bytes.push(b);
    return this;
  }
  done() {
    return Uint8Array.from(this.bytes);
  }
}

/** Class definition, format 2: runs of consecutive glyph ids that share a class. */
function classDef(classOfGlyph: Map<number, number>): Writer {
  const ids = [...classOfGlyph.keys()].sort((a, b) => a - b);
  const ranges: [number, number, number][] = [];
  for (const id of ids) {
    const cls = classOfGlyph.get(id)!;
    const last = ranges[ranges.length - 1];
    if (last && last[1] === id - 1 && last[2] === cls) last[1] = id;
    else ranges.push([id, id, cls]);
  }
  const w = new Writer().u16(2).u16(ranges.length);
  for (const [start, end, cls] of ranges) w.u16(start).u16(end).u16(cls);
  return w;
}

/** Coverage, format 1: the sorted glyph ids that start a kerned pair. */
function coverage(ids: number[]): Writer {
  const w = new Writer().u16(1).u16(ids.length);
  for (const id of ids) w.u16(id);
  return w;
}

/** Numbers the classes from 1, giving classes with the same signature the same number. */
function merge(classes: string[], signature: (cls: string) => string): Map<string, number> {
  const bySignature = new Map<string, number>();
  const index = new Map<string, number>();
  for (const cls of classes) {
    const sig = signature(cls);
    let n = bySignature.get(sig);
    if (n === undefined) bySignature.set(sig, (n = bySignature.size + 1));
    index.set(cls, n);
  }
  return index;
}

/**
 * Pairs are given between classes; each glyph belongs to one class on each side.
 * Returns null when there's nothing to kern or the table wouldn't fit 16-bit offsets.
 */
export function makeKernGpos(
  glyphClass: Map<number, string>,
  pairs: Map<string, number>,
  split: (key: string) => [string, string],
  join: (left: string, right: string) => string = (l, r) => l + r,
): Uint8Array | null {
  const lefts = new Set<string>(), rights = new Set<string>();
  for (const key of pairs.keys()) {
    const [l, r] = split(key);
    lefts.add(l);
    rights.add(r);
  }
  if (!lefts.size) return null;
  // classes that kern identically share one row (left) or column (right) of the table
  const value = (l: string, r: string) => pairs.get(join(l, r)) ?? 0;
  const leftIndex = merge([...lefts], (l) => [...rights].map((r) => value(l, r)).join(","));
  const rightIndex = merge([...rights], (r) => [...lefts].map((l) => value(l, r)).join(","));
  const class1Count = Math.max(0, ...leftIndex.values()) + 1, class2Count = Math.max(0, ...rightIndex.values()) + 1;
  const class1 = new Map<number, number>(), class2 = new Map<number, number>();
  for (const [gid, cls] of glyphClass) {
    const l = leftIndex.get(cls), r = rightIndex.get(cls);
    if (l) class1.set(gid, l);
    if (r) class2.set(gid, r);
  }
  const matrix = new Int16Array(class1Count * class2Count);
  for (const [key, value] of pairs) {
    const [l, r] = split(key);
    matrix[leftIndex.get(l)! * class2Count + rightIndex.get(r)!] = Math.max(-32768, Math.min(32767, Math.round(value)));
  }

  // PairPosFormat2 subtables: header, class records, then coverage and the two class definitions.
  // Offsets inside a subtable are 16-bit, so a big matrix is split by rows into several subtables.
  const def2 = classDef(class2);
  const subtable = (rows: number[]) => {
    const local = new Map<number, number>(rows.map((row, i) => [row, i + 1]));
    const c1 = new Map<number, number>();
    for (const [gid, row] of class1) { const n = local.get(row); if (n) c1.set(gid, n); }
    const cov = coverage([...c1.keys()].sort((x, y) => x - y));
    const def1 = classDef(c1);
    const records = (rows.length + 1) * class2Count * 2;
    const covOffset = 16 + records, def1Offset = covOffset + cov.length, def2Offset = def1Offset + def1.length;
    if (def2Offset > 0xffff) return null;
    const sub = new Writer().u16(2).u16(covOffset).u16(0x0004).u16(0).u16(def1Offset).u16(def2Offset).u16(rows.length + 1).u16(class2Count);
    for (let k = 0; k < class2Count; k++) sub.i16(0);
    for (const row of rows) for (let k = 0; k < class2Count; k++) sub.i16(matrix[row * class2Count + k]);
    return sub.append(cov).append(def1).append(def2).done();
  };
  const allRows = Array.from({ length: class1Count - 1 }, (_, i) => i + 1);
  const whole = subtable(allRows);
  let lookup: Writer;
  if (whole) {
    lookup = new Writer().u16(2).u16(0).u16(1).u16(8).append(whole);
  } else {
    // ExtensionPos (type 9): each piece is reached through a 32-bit offset
    const perChunk = Math.max(1, Math.floor(30000 / (class2Count * 2)));
    const pieces: Uint8Array[] = [];
    for (let i = 0; i < allRows.length; i += perChunk) {
      const piece = subtable(allRows.slice(i, i + perChunk));
      if (!piece) return null;
      pieces.push(piece);
    }
    const n = pieces.length;
    lookup = new Writer().u16(9).u16(0).u16(n);
    for (let i = 0; i < n; i++) lookup.u16(6 + 2 * n + 8 * i);
    let at = 6 + 2 * n + 8 * n;
    for (let i = 0; i < n; i++) {
      lookup.u16(1).u16(2).u32(at - (6 + 2 * n + 8 * i));
      at += pieces[i].length;
    }
    for (const piece of pieces) lookup.append(piece);
  }

  // one lookup (pair adjustment), one feature ("kern"), offered to the default and Latin scripts
  const lookupList = new Writer().u16(1).u16(4).append(lookup);
  const feature = new Writer().u16(0).u16(1).u16(0);
  const featureList = new Writer().u16(1).tag("kern").u16(8).append(feature);
  const langSys = () => new Writer().u16(0).u16(0xffff).u16(1).u16(0);
  const script = () => new Writer().u16(4).u16(0).append(langSys());
  const scriptA = script(), scriptB = script();
  const scriptList = new Writer().u16(2).tag("DFLT").u16(14).tag("latn").u16(14 + scriptA.length).append(scriptA).append(scriptB);

  const gpos = new Writer().u16(1).u16(0);
  const scriptOffset = 10, featureOffset = scriptOffset + scriptList.length, lookupOffset = featureOffset + featureList.length;
  gpos.u16(scriptOffset).u16(featureOffset).u16(lookupOffset).append(scriptList).append(featureList).append(lookupList);
  return gpos.done();
}

/**
 * Reads the kerning between two glyphs back from a GPOS table written above (class pairs, plain or
 * behind extension lookups): what the tests compare against, since opentype.js skips extensions.
 */
/** The GPOS table of a font file, if it has one. */
export function gposOf(font: ArrayBuffer): Uint8Array | null {
  const v = new DataView(font);
  for (let i = 0; i < v.getUint16(4); i++) {
    const at = 12 + i * 16;
    if (String.fromCharCode(...new Uint8Array(font, at, 4)) === "GPOS") return new Uint8Array(font, v.getUint32(at + 8), v.getUint32(at + 12));
  }
  return null;
}

export function readKern(gpos: Uint8Array, left: number, right: number): number {
  const v = new DataView(gpos.buffer, gpos.byteOffset, gpos.byteLength);
  const u16 = (at: number) => v.getUint16(at);
  const lookupList = u16(8);
  const lookup = lookupList + u16(lookupList + 2);
  const type = u16(lookup);
  const count = u16(lookup + 4);
  const classOf = (def: number, gid: number) => {
    if (u16(def) === 2) {
      for (let i = 0, n = u16(def + 2); i < n; i++) {
        const at = def + 4 + i * 6;
        if (gid >= u16(at) && gid <= u16(at + 2)) return u16(at + 4);
      }
    }
    return 0;
  };
  for (let s = 0; s < count; s++) {
    let sub = lookup + u16(lookup + 6 + s * 2);
    if (type === 9) sub = sub + v.getUint32(sub + 4);
    const cov = sub + u16(sub + 2);
    let covered = false;
    for (let i = 0, n = u16(cov + 2); i < n; i++) if (u16(cov + 4 + i * 2) === left) { covered = true; break; }
    if (!covered) continue;
    const c1 = classOf(sub + u16(sub + 8), left), c2 = classOf(sub + u16(sub + 10), right);
    return v.getInt16(sub + 16 + (c1 * u16(sub + 14) + c2) * 2);
  }
  return 0;
}


function checksum(data: Uint8Array) {
  let sum = 0;
  const padded = data.length + ((4 - (data.length % 4)) % 4);
  for (let i = 0; i < padded; i += 4) {
    const word = ((data[i] ?? 0) << 24) | ((data[i + 1] ?? 0) << 16) | ((data[i + 2] ?? 0) << 8) | (data[i + 3] ?? 0);
    sum = (sum + (word >>> 0)) >>> 0;
  }
  return sum;
}

/** The same font file with one more table (replacing one with that tag), checksums recomputed. */
export function withTable(font: ArrayBuffer, tag: string, table: Uint8Array): ArrayBuffer {
  const view = new DataView(font);
  const bytes = new Uint8Array(font);
  const count = view.getUint16(4);
  const tables = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    const t = String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
    const offset = view.getUint32(at + 8), length = view.getUint32(at + 12);
    tables.set(t, bytes.slice(offset, offset + length));
  }
  tables.set(tag, table);
  const tags = [...tables.keys()].sort();
  const head = tables.get("head");
  if (head) head.set([0, 0, 0, 0], 8); // checkSumAdjustment is recomputed below

  const n = tags.length;
  const power = 2 ** Math.floor(Math.log2(n));
  const dir = new Writer().u32(view.getUint32(0)).u16(n).u16(power * 16).u16(Math.log2(power)).u16(n * 16 - power * 16);
  let offset = 12 + n * 16;
  const body: Uint8Array[] = [];
  for (const t of tags) {
    const data = tables.get(t)!;
    dir.tag(t).u32(checksum(data)).u32(offset).u32(data.length);
    const pad = (4 - (data.length % 4)) % 4;
    body.push(data, new Uint8Array(pad));
    offset += data.length + pad;
  }
  const out = new Writer().append(dir);
  for (const part of body) out.append(part);
  const file = out.done();
  if (head) {
    const headOffset = new DataView(file.buffer).getUint32(12 + tags.indexOf("head") * 16 + 8);
    new DataView(file.buffer).setUint32(headOffset + 8, (0xb1b0afba - checksum(file)) >>> 0);
  }
  return file.buffer;
}
