/**
 * A Brotli compressor (RFC 7932), small enough to ship with the web font export.
 *
 * Matches come from hash chains and the last-distance cache and are chosen by a cost-based shortest
 * path; literals are coded by context (the previous byte or two) with the contexts grouped into a few
 * prefix codes; each part of the data the caller marks (a font's big tables) is its own meta-block with
 * its own codes. No static dictionary: it doesn't help font data.
 */

const INS_BASE = [0, 1, 2, 3, 4, 5, 6, 8, 10, 14, 18, 26, 34, 50, 66, 98, 130, 194, 322, 578, 1090, 2114, 6210, 22594];
const INS_EXTRA = [0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7, 8, 9, 10, 12, 14, 24];
const COPY_BASE = [2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 18, 22, 30, 38, 54, 70, 102, 134, 198, 326, 582, 1094, 2118];
const COPY_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7, 8, 9, 10, 24];
/** insert-and-copy cells by (insert code >> 3, copy code >> 3), in units of 64 symbols */
const CELLS = [[2, 3, 6], [4, 5, 8], [7, 9, 10]];
/** the order code length code lengths are stored in */
const CL_ORDER = [1, 2, 3, 4, 0, 5, 17, 6, 16, 7, 8, 9, 10, 11, 12, 13, 14, 15];
/** the fixed prefix code for code length code lengths 0–5, as written least significant bit first */
const CL_SYM = [0, 7, 3, 2, 1, 15];
const CL_LEN = [2, 4, 3, 2, 2, 4];

const NUM_COMMANDS = 704;
const NUM_DISTANCES = 64;
const MAX_MATCH = 1 << 16;
/** longest copy tried at every length; longer ones are only taken whole */
const LENGTH_SPAN = 64;
const CHAIN = 64;
const MAX_CANDIDATES = 8;
const HASH_BITS = 16;
/** a copy at least this long is taken without looking at the positions it covers */
const NICE = 256;

const log2floor = (n: number) => 31 - Math.clz32(n);

function insCode(n: number) {
  if (n < 6) return n;
  if (n < 130) { const nb = log2floor(n - 2) - 1; return (nb << 1) + ((n - 2) >> nb) + 2; }
  if (n < 2114) return log2floor(n - 66) + 10;
  return n < 6210 ? 21 : n < 22594 ? 22 : 23;
}

function copyCode(n: number) {
  if (n < 10) return n - 2;
  if (n < 134) { const nb = log2floor(n - 6) - 1; return (nb << 1) + ((n - 6) >> nb) + 4; }
  return n < 2118 ? log2floor(n - 70) + 12 : 23;
}

function commandSymbol(ins: number, copy: number, lastDistance: boolean) {
  const bits64 = (copy & 7) | ((ins & 7) << 3);
  if (lastDistance && ins < 8 && copy < 16) return copy < 8 ? bits64 : bits64 | 64;
  return (CELLS[ins >> 3][copy >> 3] << 6) | bits64;
}

/** A distance's symbol (16 and up), extra bit count and extra bits, with no postfix or direct codes. */
function distanceSymbol(d: number): [number, number, number] {
  const dist = d + 3;
  const bucket = log2floor(dist) - 1;
  const prefix = (dist >> bucket) & 1;
  return [16 + 2 * (bucket - 1) + prefix, bucket, dist - ((2 + prefix) << bucket)];
}

/** The distance a short code (0–15) stands for, given the last four distances. */
function shortDistance(code: number, c0: number, c1: number, c2: number, c3: number) {
  switch (code) {
    case 0: return c0;
    case 1: return c1;
    case 2: return c2;
    case 3: return c3;
    default: {
      const base = code < 10 ? c0 : c1;
      const k = (code - (code < 10 ? 4 : 10)) >> 1;
      return code & 1 ? base + k + 1 : base - k - 1;
    }
  }
}

// ---- bits and prefix codes ---------------------------------------------------------------

class BitWriter {
  bytes = new Uint8Array(4096);
  length = 0;
  private acc = 0;
  private count = 0;
  /** writes the low `n` bits of `value` (n ≤ 24), least significant first */
  write(n: number, value: number) {
    this.acc |= value << this.count;
    this.count += n;
    while (this.count >= 8) {
      if (this.length === this.bytes.length) {
        const grown = new Uint8Array(this.bytes.length * 2);
        grown.set(this.bytes);
        this.bytes = grown;
      }
      this.bytes[this.length++] = this.acc & 0xff;
      this.acc >>>= 8;
      this.count -= 8;
    }
  }
  finish() {
    if (this.count) this.write(8 - this.count, 0);
    return this.bytes.slice(0, this.length);
  }
}

/** Only counts what would be written. */
class BitCounter {
  bits = 0;
  write(n: number, _value: number) { this.bits += n; }
}

type Writer = { write(n: number, value: number): void };

interface PrefixCode {
  depth: Uint8Array;
  /** codes bit-reversed, ready to be written least significant bit first */
  code: Uint16Array;
  /** the symbols in use (a lone symbol is coded with no bits at all) */
  symbols: number[];
}

/** Huffman code lengths no longer than `limit`: rare symbols are counted as more common until the tree fits. */
function huffmanDepths(counts: ArrayLike<number>, size: number, limit: number, symbols: number[]): Uint8Array {
  const depth = new Uint8Array(size);
  const m = symbols.length;
  if (m === 1) depth[symbols[0]] = 1;
  if (m < 2) return depth;
  const weight = new Float64Array(2 * m);
  const parent = new Int32Array(2 * m);
  const d = new Uint8Array(2 * m);
  const keys = new Float64Array(m);
  const leaf = new Int32Array(m);
  for (let floor = 1; ; floor *= 2) {
    // sorted by weight, then symbol
    for (let k = 0; k < m; k++) keys[k] = Math.max(counts[symbols[k]], floor) * 1024 + symbols[k];
    keys.sort();
    for (let k = 0; k < m; k++) { weight[k] = Math.floor(keys[k] / 1024); leaf[k] = keys[k] - weight[k] * 1024; }
    let li = 0, inner = m, next = m;
    const pick = () => (li < m && (inner >= next || weight[li] <= weight[inner]) ? li++ : inner++);
    while (next < 2 * m - 1) {
      const a = pick(), b = pick();
      weight[next] = weight[a] + weight[b];
      parent[a] = parent[b] = next++;
    }
    d[2 * m - 2] = 0;
    let max = 0;
    for (let k = 2 * m - 3; k >= 0; k--) {
      d[k] = d[parent[k]] + 1;
      if (d[k] > max) max = d[k];
    }
    if (max <= limit) {
      for (let k = 0; k < m; k++) depth[leaf[k]] = d[k];
      return depth;
    }
  }
}

function canonicalCodes(depth: Uint8Array): Uint16Array {
  const count = new Uint16Array(16);
  for (const l of depth) if (l) count[l]++;
  const next = new Uint16Array(16);
  for (let bits = 1, code = 0; bits < 16; bits++) {
    code = (code + count[bits - 1]) << 1;
    next[bits] = code;
  }
  const codes = new Uint16Array(depth.length);
  for (let s = 0; s < depth.length; s++) {
    const l = depth[s];
    if (!l) continue;
    let c = next[l]++, r = 0;
    for (let i = 0; i < l; i++, c >>= 1) r = (r << 1) | (c & 1);
    codes[s] = r;
  }
  return codes;
}

function prefixCode(counts: ArrayLike<number>, size: number, limit = 15): PrefixCode {
  const symbols: number[] = [];
  for (let s = 0; s < size; s++) if (counts[s] > 0) symbols.push(s);
  if (!symbols.length) symbols.push(0);
  const depth = symbols.length === 1 ? new Uint8Array(size) : huffmanDepths(counts, size, limit, symbols);
  return { depth, code: canonicalCodes(depth), symbols };
}

/** Code lengths as code length symbols, runs as repeat codes 16 and 17, the way the reference encoder writes them. */
function lengthTokens(depth: Uint8Array): { sym: number[]; extra: number[] } {
  const sym: number[] = [], extra: number[] = [];
  let n = depth.length;
  while (n > 0 && depth[n - 1] === 0) n--;
  const run = (code: number, bits: number, reps: number) => {
    const s: number[] = [], e: number[] = [];
    reps -= 3;
    for (;;) {
      s.push(code);
      e.push(reps & ((1 << bits) - 1));
      reps >>= bits;
      if (!reps) break;
      reps--;
    }
    sym.push(...s.reverse());
    extra.push(...e.reverse());
  };
  let previous = 8;
  for (let i = 0; i < n;) {
    const value = depth[i];
    let reps = 1;
    while (i + reps < n && depth[i + reps] === value) reps++;
    i += reps;
    if (value === 0) {
      if (reps === 11) { sym.push(0); extra.push(0); reps--; }
      if (reps < 3) for (let k = 0; k < reps; k++) { sym.push(0); extra.push(0); }
      else run(17, 3, reps);
    } else {
      if (previous !== value) { sym.push(value); extra.push(0); reps--; }
      if (reps === 7) { sym.push(value); extra.push(0); reps--; }
      if (reps < 3) for (let k = 0; k < reps; k++) { sym.push(value); extra.push(0); }
      else run(16, 2, reps);
      previous = value;
    }
  }
  return { sym, extra };
}

function storePrefixCode(w: Writer, pc: PrefixCode, size: number) {
  if (pc.symbols.length <= 4) {
    const bits = Math.max(1, Math.ceil(Math.log2(size)));
    const order = [...pc.symbols].sort((a, b) => pc.depth[a] - pc.depth[b] || a - b);
    w.write(2, 1);
    w.write(2, order.length - 1);
    for (const s of order) w.write(bits, s);
    if (order.length === 4) w.write(1, pc.depth[order[0]] === 1 ? 1 : 0);
    return;
  }
  const { sym, extra } = lengthTokens(pc.depth);
  const hist = new Uint32Array(18);
  for (const s of sym) hist[s]++;
  const used: number[] = [];
  for (let s = 0; s < 18; s++) if (hist[s]) used.push(s);
  const clDepth = huffmanDepths(hist, 18, 5, used);
  let stored = 18;
  if (used.length > 1) while (stored > 0 && clDepth[CL_ORDER[stored - 1]] === 0) stored--;
  let skip = 0;
  if (clDepth[CL_ORDER[0]] === 0 && clDepth[CL_ORDER[1]] === 0) skip = clDepth[CL_ORDER[2]] === 0 ? 3 : 2;
  w.write(2, skip);
  for (let i = skip; i < stored; i++) {
    const l = clDepth[CL_ORDER[i]];
    w.write(CL_LEN[l], CL_SYM[l]);
  }
  if (used.length === 1) clDepth[used[0]] = 0;
  const clCode = canonicalCodes(clDepth);
  for (let i = 0; i < sym.length; i++) {
    w.write(clDepth[sym[i]], clCode[sym[i]]);
    if (sym[i] === 16) w.write(2, extra[i]);
    else if (sym[i] === 17) w.write(3, extra[i]);
  }
}

/** Bits a histogram takes coded with its own prefix code, the code itself included. */
function codedBits(counts: ArrayLike<number>, size: number) {
  const pc = prefixCode(counts, size);
  const counter = new BitCounter();
  storePrefixCode(counter, pc, size);
  let bits = counter.bits;
  for (const s of pc.symbols) bits += counts[s] * pc.depth[s];
  return bits;
}

// ---- literal contexts ----------------------------------------------------------------------

/** Context modes this encoder tries: LSB6 (0), MSB6 (1) and signed (3). */
const MODES = [0, 1, 3] as const;
type Mode = (typeof MODES)[number];

const SIGNED = new Uint8Array(256);
for (let i = 0; i < 256; i++) SIGNED[i] = i === 0 ? 0 : i < 16 ? 1 : i < 64 ? 2 : i < 128 ? 3 : i < 192 ? 4 : i < 240 ? 5 : i < 255 ? 6 : 7;

function contextIds(data: Uint8Array, mode: Mode): Uint8Array {
  const ids = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) {
    const p1 = i > 0 ? data[i - 1] : 0, p2 = i > 1 ? data[i - 2] : 0;
    ids[i] = mode === 0 ? p1 & 0x3f : mode === 1 ? p1 >> 2 : (SIGNED[p1] << 3) | SIGNED[p2];
  }
  return ids;
}

interface LiteralModel {
  mode: Mode;
  ids: Uint8Array;
  /** context id → prefix code index */
  map: Uint8Array;
  histograms: Uint32Array[];
  bits: number;
}

/** Groups the 64 contexts' literal histograms, merging the pair that saves the most bits until none does. */
function clusterContexts(hists: Uint32Array[]): { map: Uint8Array; histograms: Uint32Array[]; bits: number } {
  type Group = { ids: number[]; h: Uint32Array; bits: number };
  const live = new Map<number, Group>();
  hists.forEach((h, id) => { if (h.some((c) => c > 0)) live.set(id, { ids: [id], h, bits: codedBits(h, 256) }); });
  if (!live.size) live.set(0, { ids: [0], h: hists[0], bits: 0 });
  const unused = hists.map((_, id) => id).filter((id) => !live.has(id));
  const gains = new Map<number, Map<number, { saved: number; h: Uint32Array; bits: number }>>();
  const evaluate = (a: number, b: number) => {
    const A = live.get(a)!, B = live.get(b)!;
    const h = new Uint32Array(256);
    for (let i = 0; i < 256; i++) h[i] = A.h[i] + B.h[i];
    const bits = codedBits(h, 256);
    const [lo, hi] = a < b ? [a, b] : [b, a];
    let row = gains.get(lo);
    if (!row) gains.set(lo, (row = new Map()));
    row.set(hi, { saved: A.bits + B.bits - bits, h, bits });
  };
  const ids = [...live.keys()];
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) evaluate(ids[i], ids[j]);
  let nextId = 64;
  while (live.size > 1) {
    let best: [number, number] | null = null, bestSaved = 0;
    for (const [lo, row] of gains) for (const [hi, g] of row) if (g.saved > bestSaved) { bestSaved = g.saved; best = [lo, hi]; }
    if (!best) break;
    const [a, b] = best;
    const { h, bits } = gains.get(a)!.get(b)!;
    const merged: Group = { ids: [...live.get(a)!.ids, ...live.get(b)!.ids], h, bits };
    live.delete(a);
    live.delete(b);
    gains.delete(a);
    gains.delete(b);
    for (const row of gains.values()) { row.delete(a); row.delete(b); }
    const id = nextId++;
    const others = [...live.keys()];
    live.set(id, merged);
    for (const other of others) evaluate(other, id);
  }
  const map = new Uint8Array(64);
  const histograms: Uint32Array[] = [];
  let bits = 0;
  for (const g of live.values()) {
    for (const id of g.ids) map[id] = histograms.length;
    histograms.push(g.h);
    bits += g.bits;
  }
  for (const id of unused) map[id] = 0;
  // the context map costs a few bits per context once there is more than one code
  return { map, histograms, bits: bits + (histograms.length > 1 ? 64 * Math.log2(histograms.length) + 16 : 0) };
}

function literalModel(data: Uint8Array, isLiteral: Uint8Array, contexts: Map<Mode, Uint8Array>, start: number, end: number): LiteralModel {
  let best: LiteralModel | null = null;
  for (const mode of MODES) {
    const ids = contexts.get(mode)!;
    const hists = Array.from({ length: 64 }, () => new Uint32Array(256));
    for (let i = start; i < end; i++) if (isLiteral[i]) hists[ids[i]][data[i]]++;
    const c = clusterContexts(hists);
    if (!best || c.bits < best.bits) best = { mode, ids, ...c };
  }
  return best!;
}

// ---- parsing -------------------------------------------------------------------------------

interface Commands {
  ins: number[];
  copy: number[];
  dist: number[];
  /** short distance code 0–15, or -1 for a distance written out */
  code: number[];
  /** literals after the last copy */
  tail: number;
}

interface Matches {
  start: Int32Array;
  len: Int32Array;
  dist: Int32Array;
}

const matchLength = (data: Uint8Array, a: number, b: number, max: number) => {
  let l = 0;
  while (l < max && data[a + l] === data[b + l]) l++;
  return l;
};

/** For every position, matches of 4 bytes and more with strictly growing lengths, nearest first. */
function findMatches(data: Uint8Array, maxDistance: number): Matches {
  const n = data.length;
  const head = new Int32Array(1 << HASH_BITS).fill(-1);
  const prev = new Int32Array(n);
  const start = new Int32Array(n + 1);
  let len = new Int32Array(n * 2 + 16), dist = new Int32Array(n * 2 + 16);
  let count = 0;
  for (let i = 0; i < n; i++) {
    start[i] = count;
    if (i + 4 > n) continue;
    const h = Math.imul(data[i] | (data[i + 1] << 8) | (data[i + 2] << 16) | (data[i + 3] << 24), 0x1e35a7bd) >>> (32 - HASH_BITS);
    const max = Math.min(MAX_MATCH, n - i);
    let best = 3, found = 0;
    for (let j = head[h], steps = 0; j >= 0 && steps < CHAIN; j = prev[j], steps++) {
      const d = i - j;
      if (d > maxDistance) break;
      if (data[j + best] !== data[i + best] || data[j] !== data[i]) continue;
      const l = matchLength(data, j, i, max);
      if (l > best) {
        if (count >= len.length) {
          const l2 = new Int32Array(len.length * 2), d2 = new Int32Array(len.length * 2);
          l2.set(len);
          d2.set(dist);
          len = l2;
          dist = d2;
        }
        len[count] = l;
        dist[count++] = d;
        best = l;
        if (++found >= MAX_CANDIDATES || l === max) break;
      }
    }
    prev[i] = head[h];
    head[h] = i;
    if (best >= NICE) {
      // the parse jumps over a long copy, so the positions inside only go into the hash chains
      for (let k = i + 1; k < i + best && k + 4 <= n; k++) {
        start[k] = count;
        const hk = Math.imul(data[k] | (data[k + 1] << 8) | (data[k + 2] << 16) | (data[k + 3] << 24), 0x1e35a7bd) >>> (32 - HASH_BITS);
        prev[k] = head[hk];
        head[hk] = k;
      }
      for (let k = Math.max(i + 1, n - 3); k < i + best; k++) start[k] = count;
      i += best - 1;
    }
  }
  start[n] = count;
  return { start, len, dist };
}

interface Costs {
  /** by position: literals are priced in their context */
  literal: Float32Array;
  /** which block's command and distance costs apply, by position */
  block: Uint16Array;
  command: Float32Array[];
  distance: Float32Array[];
}

function costsOf(counts: ArrayLike<number>, size: number) {
  let total = 0;
  for (let i = 0; i < size; i++) total += counts[i];
  const out = new Float32Array(size);
  const missing = Math.log2(total + 2) + 2;
  for (let i = 0; i < size; i++) out[i] = counts[i] ? Math.log2(total / counts[i]) : missing;
  return out;
}

/** The cheapest way through the data under the given costs: copies, cached distances and literals. */
function shortestPath(data: Uint8Array, m: Matches, costs: Costs, maxDistance: number): Commands {
  const n = data.length;
  const cost = new Float64Array(n + 1).fill(Infinity);
  const len = new Int32Array(n + 1), dist = new Int32Array(n + 1), code = new Int8Array(n + 1), ins = new Int32Array(n + 1);
  const cache = new Int32Array(4 * (n + 1));
  cache.set([4, 11, 15, 16]);
  cost[0] = 0;
  const { literal } = costs;
  const relax = (i: number, j: number, total: number, l: number, d: number, c: number) => {
    if (total >= cost[j]) return;
    cost[j] = total;
    len[j] = l;
    dist[j] = d;
    code[j] = c;
    ins[j] = 0;
    if (c === 0) cache.copyWithin(4 * j, 4 * i, 4 * i + 4);
    else {
      cache[4 * j] = d;
      cache[4 * j + 1] = cache[4 * i];
      cache[4 * j + 2] = cache[4 * i + 1];
      cache[4 * j + 3] = cache[4 * i + 2];
    }
  };
  for (let i = 0; i < n; i++) {
    const here = cost[i];
    const lit = here + literal[i];
    if (lit < cost[i + 1]) {
      cost[i + 1] = lit;
      len[i + 1] = 0;
      ins[i + 1] = ins[i] + 1;
      cache.copyWithin(4 * (i + 1), 4 * i, 4 * i + 4);
    }
    const ic = insCode(ins[i]);
    const base = here + INS_EXTRA[ic];
    const command = costs.command[costs.block[i]], distance = costs.distance[costs.block[i]];
    const max = Math.min(MAX_MATCH, n - i);
    const c0 = cache[4 * i], c1 = cache[4 * i + 1], c2 = cache[4 * i + 2], c3 = cache[4 * i + 3];
    let longest = 0;
    for (let c = 0; c < 16; c++) {
      const d = shortDistance(c, c0, c1, c2, c3);
      if (d < 1 || d > i || d > maxDistance) continue;
      const L = matchLength(data, i - d, i, max);
      if (L < 2) continue;
      if (L > longest) longest = L;
      const top = Math.min(L, LENGTH_SPAN);
      for (let l = 2; l <= L; l = l < top ? l + 1 : l === L ? L + 1 : L) {
        const cc = copyCode(l);
        const symbolCost = c === 0 && ic < 8 && cc < 16 ? command[commandSymbol(ic, cc, true)] : command[commandSymbol(ic, cc, false)] + distance[c];
        relax(i, i + l, base + symbolCost + COPY_EXTRA[cc], l, d, c);
      }
    }
    let shorter = 3;
    for (let k = m.start[i]; k < m.start[i + 1]; k++) {
      const L = m.len[k], d = m.dist[k];
      const [ds, nb] = distanceSymbol(d);
      const dc = distance[ds] + nb;
      const top = Math.min(L, LENGTH_SPAN);
      for (let l = shorter + 1; l <= L; l = l < top ? l + 1 : l === L ? L + 1 : L) {
        const cc = copyCode(l);
        relax(i, i + l, base + command[commandSymbol(ic, cc, false)] + dc + COPY_EXTRA[cc], l, d, -1);
      }
      shorter = L;
      if (L > longest) longest = L;
    }
    if (longest >= NICE) i += longest - 1;
  }
  const ends: number[] = [];
  for (let j = n; j > 0;) {
    if (len[j]) { ends.push(j); j -= len[j]; } else j--;
  }
  ends.reverse();
  const out: Commands = { ins: [], copy: [], dist: [], code: [], tail: 0 };
  let at = 0;
  for (const j of ends) {
    const l = len[j];
    out.ins.push(j - l - at);
    out.copy.push(l);
    out.dist.push(dist[j]);
    out.code.push(code[j]);
    at = j;
  }
  out.tail = n - at;
  return out;
}

interface Stats {
  command: Uint32Array;
  distance: Uint32Array;
  isLiteral: Uint8Array;
}

/** Histograms of a block's commands; isLiteral marks literal positions relative to the block's start. */
function statsOf(cmds: Commands, n: number): Stats {
  const command = new Uint32Array(NUM_COMMANDS), distance = new Uint32Array(NUM_DISTANCES), isLiteral = new Uint8Array(n);
  let at = 0;
  for (let k = 0; k < cmds.copy.length; k++) {
    const ic = insCode(cmds.ins[k]), cc = copyCode(cmds.copy[k]), c = cmds.code[k];
    const implicit = c === 0 && ic < 8 && cc < 16;
    command[commandSymbol(ic, cc, implicit)]++;
    if (!implicit) distance[c >= 0 ? c : distanceSymbol(cmds.dist[k])[0]]++;
    isLiteral.fill(1, at, at + cmds.ins[k]);
    at += cmds.ins[k] + cmds.copy[k];
  }
  if (cmds.tail) {
    command[commandSymbol(insCode(cmds.tail), 2, true)]++;
    isLiteral.fill(1, at);
  }
  return { command, distance, isLiteral };
}

// ---- the stream ------------------------------------------------------------------------------

/** NBLTYPES / NTREES: 1–256 */
function writeCount(w: Writer, value: number) {
  if (value === 1) return w.write(1, 0);
  const n = log2floor(value - 1);
  w.write(1, 1);
  w.write(3, n);
  if (n) w.write(n, value - 1 - (1 << n));
}

function writeWindow(w: Writer, lgwin: number) {
  if (lgwin === 16) w.write(1, 0);
  else if (lgwin === 17) { w.write(1, 1); w.write(3, 0); w.write(3, 0); }
  else if (lgwin > 17) { w.write(1, 1); w.write(3, lgwin - 17); }
  else { w.write(1, 1); w.write(3, 0); w.write(3, lgwin - 8); }
}

interface Block {
  start: number;
  end: number;
  cmds: Commands;
  stats: Stats;
  model: LiteralModel;
}

/**
 * Cuts the parse into meta-blocks near the given boundaries, each with its own prefix codes; a boundary
 * inside a copy moves to the copy's end. The window and the distance cache carry on across them.
 */
function splitBlocks(cmds: Commands, bounds: number[], n: number): { start: number; end: number; cmds: Commands }[] {
  const blocks: { start: number; end: number; cmds: Commands }[] = [];
  let cur: Commands = { ins: [], copy: [], dist: [], code: [], tail: 0 };
  let start = 0, pos = 0, pending = 0, b = 1;
  const close = () => {
    cur.tail = pending;
    blocks.push({ start, end: pos, cmds: cur });
    cur = { ins: [], copy: [], dist: [], code: [], tail: 0 };
    pending = 0;
    start = pos;
  };
  const literals = (count: number) => {
    while (count > 0) {
      const take = Math.min(count, bounds[b] - pos);
      pending += take;
      pos += take;
      count -= take;
      if (pos === bounds[b] && pos < n) { close(); b++; }
    }
  };
  for (let k = 0; k < cmds.copy.length; k++) {
    literals(cmds.ins[k]);
    cur.ins.push(pending);
    cur.copy.push(cmds.copy[k]);
    cur.dist.push(cmds.dist[k]);
    cur.code.push(cmds.code[k]);
    pending = 0;
    pos += cmds.copy[k];
    if (bounds[b] <= pos && pos < n) {
      while (bounds[b] <= pos) b++;
      close();
    }
  }
  literals(cmds.tail);
  close();
  return blocks;
}

function writeBlock(w: Writer, data: Uint8Array, block: Block, last: boolean) {
  const { start, end, cmds, stats, model } = block;
  const length = end - start;
  w.write(1, last ? 1 : 0); // ISLAST
  if (last) w.write(1, 0); // ISLASTEMPTY
  const nibbles = Math.max(4, Math.ceil((log2floor(Math.max(1, length - 1)) + 1) / 4));
  w.write(2, nibbles - 4);
  for (let k = 0; k < nibbles; k++) w.write(4, ((length - 1) >>> (4 * k)) & 15);
  if (!last) w.write(1, 0); // ISUNCOMPRESSED
  writeCount(w, 1); // literal block types
  writeCount(w, 1); // insert-and-copy block types
  writeCount(w, 1); // distance block types
  w.write(2, 0); // NPOSTFIX
  w.write(4, 0); // NDIRECT
  w.write(2, model.mode);
  const trees = model.histograms.length;
  writeCount(w, trees);
  if (trees > 1) {
    const counts = new Uint32Array(trees);
    for (const t of model.map) counts[t]++;
    const pc = prefixCode(counts, trees);
    w.write(1, 0); // no run-length codes
    storePrefixCode(w, pc, trees);
    for (const t of model.map) w.write(pc.depth[t], pc.code[t]);
    w.write(1, 0); // no move-to-front
  }
  writeCount(w, 1); // distance trees
  const literalCodes = model.histograms.map((h) => prefixCode(h, 256));
  const commandCode = prefixCode(stats.command, NUM_COMMANDS);
  const distanceCode = prefixCode(stats.distance, NUM_DISTANCES);
  for (const pc of literalCodes) storePrefixCode(w, pc, 256);
  storePrefixCode(w, commandCode, NUM_COMMANDS);
  storePrefixCode(w, distanceCode, NUM_DISTANCES);

  let at = start;
  const literals = (count: number) => {
    for (const end = at + count; at < end; at++) {
      const pc = literalCodes[model.map[model.ids[at]]];
      w.write(pc.depth[data[at]], pc.code[data[at]]);
    }
  };
  const command = (insLen: number, copyLen: number, lastDistance: boolean) => {
    const ic = insCode(insLen), cc = copyCode(copyLen);
    const implicit = lastDistance && ic < 8 && cc < 16;
    const sym = commandSymbol(ic, cc, implicit);
    w.write(commandCode.depth[sym], commandCode.code[sym]);
    if (INS_EXTRA[ic]) w.write(INS_EXTRA[ic], insLen - INS_BASE[ic]);
    if (COPY_EXTRA[cc]) w.write(COPY_EXTRA[cc], copyLen - COPY_BASE[cc]);
    return implicit;
  };
  for (let k = 0; k < cmds.copy.length; k++) {
    const c = cmds.code[k];
    const implicit = command(cmds.ins[k], cmds.copy[k], c === 0);
    literals(cmds.ins[k]);
    if (!implicit) {
      if (c >= 0) w.write(distanceCode.depth[c], distanceCode.code[c]);
      else {
        const [sym, nb, extra] = distanceSymbol(cmds.dist[k]);
        w.write(distanceCode.depth[sym], distanceCode.code[sym]);
        if (nb) w.write(nb, extra);
      }
    }
    at += cmds.copy[k];
  }
  if (cmds.tail) {
    // the meta-block ends inside these literals, so the copy part is never read
    command(cmds.tail, 4, true);
    literals(cmds.tail);
  }
}

function modelBlocks(data: Uint8Array, cmds: Commands, bounds: number[], contexts: Map<Mode, Uint8Array>): Block[] {
  return splitBlocks(cmds, bounds, data.length).map((b) => {
    const stats = statsOf(b.cmds, b.end - b.start);
    const isLiteral = new Uint8Array(data.length);
    isLiteral.set(stats.isLiteral, b.start);
    return { ...b, stats, model: literalModel(data, isLiteral, contexts, b.start, b.end) };
  });
}

export interface BrotliOptions {
  /** offsets where the data changes character (font tables): each part gets its own prefix codes */
  boundaries?: number[];
}

/** Brotli-compresses `data` into a stream any Brotli decoder reads. */
export function brotliCompress(data: Uint8Array, options: BrotliOptions = {}): Uint8Array {
  const n = data.length;
  if (n === 0) return Uint8Array.of(6);
  if (n > 1 << 24) throw new Error("brotliCompress handles up to 16 MiB");
  const bounds = [0, ...[...new Set(options.boundaries ?? [])].filter((b) => b > 0 && b < n).sort((a, b) => a - b), n];
  const lgwin = Math.max(10, Math.min(24, Math.ceil(Math.log2(n + 16))));
  const maxDistance = (1 << lgwin) - 16;
  const matches = findMatches(data, maxDistance);
  const contexts = new Map(MODES.map((mode) => [mode, contextIds(data, mode)] as const));

  // Literals are priced by their frequency in each part, commands and distances by typical sizes.
  // (Re-pricing with the parse's own statistics and parsing again came out no smaller on fonts.)
  const costs: Costs = { literal: new Float32Array(n), block: new Uint16Array(n), command: [], distance: [] };
  const distance = new Float32Array(NUM_DISTANCES).map((_, s) => (s < 16 ? 3 + (s >> 2) : 6));
  const command = new Float32Array(NUM_COMMANDS).fill(7);
  for (let s = 0; s + 1 < bounds.length; s++) {
    const counts = new Uint32Array(256);
    for (let i = bounds[s]; i < bounds[s + 1]; i++) counts[data[i]]++;
    const flat = costsOf(counts, 256);
    for (let i = bounds[s]; i < bounds[s + 1]; i++) { costs.literal[i] = flat[data[i]]; costs.block[i] = s; }
    costs.command.push(command);
    costs.distance.push(distance);
  }
  const blocks = modelBlocks(data, shortestPath(data, matches, costs, maxDistance), bounds, contexts);
  const w = new BitWriter();
  writeWindow(w, lgwin);
  blocks.forEach((b, k) => writeBlock(w, data, b, k === blocks.length - 1));
  return w.finish();
}
