import { brotliCompress } from "./brotli";

/** Tags with a one-byte code in the WOFF2 table directory, by index. */
const KNOWN_TAGS = [
  "cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm", "glyf", "loca", "prep", "CFF ", "VORG", "EBDT",
  "EBLC", "gasp", "hdmx", "kern", "LTSH", "PCLT", "VDMX", "vhea", "vmtx", "BASE", "GDEF", "GPOS", "GSUB", "EBSC", "JSTF", "MATH",
  "CBDT", "CBLC", "COLR", "CPAL", "SVG ", "sbix", "acnt", "avar", "bdat", "bloc", "bsln", "cvar", "fdsc", "feat", "fmtx", "fvar",
  "gvar", "hsty", "just", "lcar", "mort", "morx", "opbd", "prop", "trak", "Zapf", "Silf", "Glat", "Gloc", "Feat", "Sill",
];
/** tables at least this big get their own Brotli meta-block; smaller neighbours share one */
const OWN_BLOCK = 4096;

function base128(value: number): number[] {
  const out = [value & 0x7f];
  for (value = Math.floor(value / 128); value > 0; value = Math.floor(value / 128)) out.unshift(0x80 | (value & 0x7f));
  return out;
}

const checksum = (bytes: Uint8Array, from: number, length: number) => {
  let sum = 0;
  for (let i = 0; i < length; i += 4) {
    const at = from + i;
    sum = (sum + (((bytes[at] << 24) | ((i + 1 < length ? bytes[at + 1] : 0) << 16) | ((i + 2 < length ? bytes[at + 2] : 0) << 8) | (i + 3 < length ? bytes[at + 3] : 0)) >>> 0)) >>> 0;
  }
  return sum;
};

/**
 * WOFF2 from an OpenType font with CFF outlines. CFF fonts have no glyf/loca, so every table uses the
 * null transform: the tables, sorted by tag, go into one Brotli stream back to back. Like fontTools,
 * the head table gets flag bit 11 ("losslessly transformed") and a new checkSumAdjustment for the font
 * a decoder rebuilds. No metadata or private block.
 *
 * Table boundaries are compression hints for the browser encoder. Native Brotli chooses
 * its own block boundaries; both encoders must preserve the same concatenated table bytes.
 */
export function woff2(font: ArrayBuffer, compress = brotliCompress): Uint8Array {
  const src = new Uint8Array(font);
  const view = new DataView(font);
  const flavor = view.getUint32(0);
  const count = view.getUint16(4);
  const tables = Array.from({ length: count }, (_, i) => {
    const at = 12 + i * 16;
    const tag = String.fromCharCode(src[at], src[at + 1], src[at + 2], src[at + 3]);
    const offset = view.getUint32(at + 8), length = view.getUint32(at + 12);
    return { tag, data: src.slice(offset, offset + length) };
  });
  if (tables.some((t) => t.tag === "glyf" || t.tag === "loca")) throw new Error("woff2() is for CFF fonts; TrueType outlines need the glyf transform");
  tables.sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));

  // the sfnt a decoder rebuilds: header, directory, tables padded to 4 bytes, in this order
  const head = tables.find((t) => t.tag === "head");
  if (head) {
    const h = new DataView(head.data.buffer);
    h.setUint16(16, h.getUint16(16) | (1 << 11));
    h.setUint32(8, 0);
  }
  let totalSfntSize = 12 + 16 * count;
  const sums: number[] = [];
  for (const t of tables) {
    sums.push(checksum(t.data, 0, t.data.length));
    totalSfntSize += (t.data.length + 3) & ~3;
  }
  if (head) {
    const power = 2 ** Math.floor(Math.log2(count));
    const dir = new Uint8Array(12 + 16 * count);
    const d = new DataView(dir.buffer);
    d.setUint32(0, flavor);
    d.setUint16(4, count);
    d.setUint16(6, power * 16);
    d.setUint16(8, Math.log2(power));
    d.setUint16(10, count * 16 - power * 16);
    let offset = 12 + 16 * count;
    tables.forEach((t, i) => {
      const at = 12 + i * 16;
      for (let k = 0; k < 4; k++) dir[at + k] = t.tag.charCodeAt(k);
      d.setUint32(at + 4, sums[i]);
      d.setUint32(at + 8, offset);
      d.setUint32(at + 12, t.data.length);
      offset += (t.data.length + 3) & ~3;
    });
    const total = sums.reduce((a, s) => (a + s) >>> 0, checksum(dir, 0, dir.length));
    new DataView(head.data.buffer).setUint32(8, (0xb1b0afba - total) >>> 0);
  }

  const stream = new Uint8Array(tables.reduce((a, t) => a + t.data.length, 0));
  const boundaries: number[] = [];
  let at = 0;
  tables.forEach((t, i) => {
    if (i > 0 && (t.data.length >= OWN_BLOCK || tables[i - 1].data.length >= OWN_BLOCK)) boundaries.push(at);
    stream.set(t.data, at);
    at += t.data.length;
  });
  const compressed = compress(stream, { boundaries });

  const directory: number[] = [];
  for (const t of tables) {
    const known = KNOWN_TAGS.indexOf(t.tag);
    directory.push(known >= 0 ? known : 63);
    if (known < 0) for (let k = 0; k < 4; k++) directory.push(t.tag.charCodeAt(k));
    directory.push(...base128(t.data.length));
  }
  const unpadded = 48 + directory.length + compressed.length;
  const length = (unpadded + 3) & ~3;
  const out = new Uint8Array(length);
  const w = new DataView(out.buffer);
  w.setUint32(0, 0x774f4632); // wOF2
  w.setUint32(4, flavor);
  w.setUint32(8, length);
  w.setUint16(12, count);
  w.setUint32(16, totalSfntSize);
  w.setUint32(20, compressed.length);
  // the font's version, as fontTools writes it
  if (head) {
    w.setUint16(24, new DataView(head.data.buffer).getUint16(4));
    w.setUint16(26, new DataView(head.data.buffer).getUint16(6));
  }
  // metaOffset, metaLength, metaOrigLength, privOffset, privLength stay 0
  out.set(directory, 48);
  out.set(compressed, 48 + directory.length);
  return out;
}