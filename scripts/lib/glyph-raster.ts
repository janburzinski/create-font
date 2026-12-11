import type { FontDoc, Vec } from "../../src/types/font";
import { compileGlyph } from "../../src/lib/glyphs/compile";

/** A glyph's outline filled (nonzero) into a bitmap, `pxPerEm` pixels to the em, with a 2 px margin. */
export function rasterize(doc: FontDoc, char: string, pxPerEm = 200) {
  const g = compileGlyph(doc, char);
  if (!g?.bounds) return null;
  const s = pxPerEm / doc.metrics.upm, b = g.bounds;
  const w = Math.ceil((b.maxX - b.minX) * s) + 4, h = Math.ceil((b.maxY - b.minY) * s) + 4;
  const ink = new Uint8Array(w * h);
  const edges: [number, number, number, number][] = [];
  for (const c of g.contours) for (let i = 0; i < c.length; i++) {
    const p = c[i], q = c[(i + 1) % c.length];
    edges.push([(p[0] - b.minX) * s + 2, (b.maxY - p[1]) * s + 2, (q[0] - b.minX) * s + 2, (b.maxY - q[1]) * s + 2]);
  }
  for (let row = 0; row < h; row++) {
    const y = row + 0.5;
    const hits: [number, number][] = [];
    for (const [x0, y0, x1, y1] of edges) {
      if (y0 === y1 || y < Math.min(y0, y1) || y >= Math.max(y0, y1)) continue;
      hits.push([x0 + ((y - y0) / (y1 - y0)) * (x1 - x0), y1 > y0 ? 1 : -1]);
    }
    hits.sort((a, c) => a[0] - c[0]);
    let wind = 0;
    for (let k = 0; k < hits.length; k++) {
      const before = wind;
      wind += hits[k][1];
      if (before === 0 && wind !== 0) {
        let j = k + 1, wj = wind;
        while (j < hits.length && wj !== 0) wj += hits[j++][1];
        const from = Math.max(0, Math.ceil(hits[k][0] - 0.5)), to = Math.min(w - 1, Math.floor((hits[j - 1]?.[0] ?? w) - 0.5));
        for (let x = from; x <= to; x++) ink[row * w + x] = 1;
      }
    }
  }
  return { ink, w, h };
}

/** Background regions enclosed by ink (counters), by area in pixels, top to bottom; specks under 3 px are ignored. */
export function counters(r: { ink: Uint8Array; w: number; h: number }) {
  const { ink, w, h } = r;
  const label = new Int32Array(w * h).fill(-1);
  const out: { area: number; y: number; x: number }[] = [];
  const fill = (start: number, id: number) => {
    const stack = [start];
    label[start] = id;
    let area = 0, sy = 0, sx = 0, border = false;
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % w, y = (p - x) / w;
      area++; sy += y; sx += x;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) border = true;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (q >= 0 && !ink[q] && label[q] < 0) { label[q] = id; stack.push(q); }
      }
    }
    return { area, y: sy / area, x: sx / area, border };
  };
  let id = 0;
  for (let p = 0; p < w * h; p++) {
    if (ink[p] || label[p] >= 0) continue;
    const c = fill(p, id++);
    if (!c.border && c.area >= 3) out.push({ area: c.area, y: c.y, x: c.x });
  }
  return out.sort((a, b) => a.y - b.y || a.x - b.x);
}

/** White runs between ink along the bitmap's middle column: the gaps of open shapes like s. */
export function middleGaps(r: { ink: Uint8Array; w: number; h: number }) {
  const x = Math.floor(r.w / 2), gaps: number[] = [];
  let seenInk = false, run = 0;
  for (let y = 0; y < r.h; y++) {
    if (r.ink[y * r.w + x]) { if (seenInk && run) gaps.push(run); seenInk = true; run = 0; }
    else if (seenInk) run++;
  }
  return gaps;
}

/** The widest ink run across a glyph at height y, in font units: a stem's thickness. */
export function stemAt(doc: FontDoc, char: string, y: number) {
  const g = compileGlyph(doc, char);
  if (!g) return 0;
  const hits: [number, number][] = [];
  for (const c of g.contours) for (let i = 0; i < c.length; i++) {
    const p: Vec = c[i], q: Vec = c[(i + 1) % c.length];
    if (p[1] === q[1] || y < Math.min(p[1], q[1]) || y >= Math.max(p[1], q[1])) continue;
    hits.push([p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0]), q[1] > p[1] ? 1 : -1]);
  }
  hits.sort((a, b) => a[0] - b[0]);
  let wind = 0, start = 0, widest = 0;
  for (const [x, d] of hits) {
    const before = wind;
    wind += d;
    if (before === 0 && wind !== 0) start = x;
    else if (before !== 0 && wind === 0) widest = Math.max(widest, x - start);
  }
  return widest;
}