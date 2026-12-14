/**
 * A small software rasterizer and PNG encoder, so agent tools can draw pictures anywhere: in the
 * editor tab and on the server, where there's no canvas. Filled shapes use the nonzero rule with
 * 4 sub-scanlines and exact horizontal coverage for antialiasing.
 */
export type Rgba = readonly [number, number, number, number];
/** An opaque colour: backgrounds, since pictures are PNGs without alpha. */
export type Rgb = readonly [number, number, number];
type Pt = readonly [number, number];

const SUB = 4;

interface Edge { x0: number; y0: number; y1: number; slope: number; dir: number }

export class Raster {
  readonly width: number;
  readonly height: number;
  private rgb: Float32Array;
  private clipRect = { x0: 0, y0: 0, x1: 0, y1: 0 };

  constructor(width: number, height: number, background: Rgb) {
    this.width = Math.max(1, Math.ceil(width));
    this.height = Math.max(1, Math.ceil(height));
    this.rgb = new Float32Array(this.width * this.height * 3);
    for (let i = 0; i < this.rgb.length; i += 3) {
      this.rgb[i] = background[0];
      this.rgb[i + 1] = background[1];
      this.rgb[i + 2] = background[2];
    }
    this.clip();
  }

  /** Limits drawing to a rectangle; no arguments draws everywhere again. */
  clip(x = 0, y = 0, w = this.width, h = this.height) {
    // whole pixels: the scanline loops index by them
    this.clipRect = { x0: Math.max(0, Math.round(x)), y0: Math.max(0, Math.round(y)), x1: Math.min(this.width, Math.round(x + w)), y1: Math.min(this.height, Math.round(y + h)) };
  }

  private blend(i: number, color: Rgba, alpha: number) {
    const a = alpha * color[3];
    if (a <= 0) return;
    const k = i * 3;
    this.rgb[k] += (color[0] - this.rgb[k]) * a;
    this.rgb[k + 1] += (color[1] - this.rgb[k + 1]) * a;
    this.rgb[k + 2] += (color[2] - this.rgb[k + 2]) * a;
  }

  /** A rectangle with antialiased edges. */
  fillRect(x: number, y: number, w: number, h: number, color: Rgba) {
    this.fill([[[x, y], [x + w, y], [x + w, y + h], [x, y + h]]], color);
  }

  /** Closed polygons, nonzero winding. */
  fill(contours: readonly (readonly Pt[])[], color: Rgba) {
    const edges: Edge[] = [];
    let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
    for (const c of contours) {
      for (let i = 0; i < c.length; i++) {
        const a = c[i], b = c[(i + 1) % c.length];
        if (a[0] < minX) minX = a[0];
        if (a[0] > maxX) maxX = a[0];
        if (a[1] === b[1]) continue;
        const [top, bottom, dir] = a[1] < b[1] ? [a, b, 1] : [b, a, -1];
        edges.push({ x0: top[0], y0: top[1], y1: bottom[1], slope: (bottom[0] - top[0]) / (bottom[1] - top[1]), dir });
        if (top[1] < minY) minY = top[1];
        if (bottom[1] > maxY) maxY = bottom[1];
      }
    }
    const clip = this.clipRect;
    const rowStart = Math.max(clip.y0, Math.floor(minY)), rowEnd = Math.min(clip.y1, Math.ceil(maxY));
    if (!edges.length || rowStart >= rowEnd || maxX < clip.x0 || minX > clip.x1) return;
    edges.sort((p, q) => p.y0 - q.y0);
    const xs0 = Math.max(clip.x0, Math.floor(minX)), xs1 = Math.min(clip.x1, Math.ceil(maxX) + 1);
    const acc = new Float32Array(this.width + 1);
    const active: Edge[] = [];
    const hits: { x: number; dir: number }[] = [];
    let next = 0;
    const k = 1 / SUB;
    const span = (a: number, b: number) => {
      a = Math.max(a, clip.x0);
      b = Math.min(b, clip.x1);
      if (b <= a) return;
      const ia = Math.floor(a), ib = Math.floor(b);
      if (ia === ib) { acc[ia] += (b - a) * k; return; }
      acc[ia] += (ia + 1 - a) * k;
      for (let i = ia + 1; i < ib; i++) acc[i] += k;
      if (ib < this.width) acc[ib] += (b - ib) * k;
    };
    for (let row = rowStart; row < rowEnd; row++) {
      acc.fill(0, xs0, xs1);
      for (let s = 0; s < SUB; s++) {
        const y = row + (s + 0.5) / SUB;
        while (next < edges.length && edges[next].y0 <= y) active.push(edges[next++]);
        hits.length = 0;
        for (let i = active.length - 1; i >= 0; i--) {
          const e = active[i];
          if (e.y1 <= y) { active.splice(i, 1); continue; }
          if (e.y0 <= y) hits.push({ x: e.x0 + (y - e.y0) * e.slope, dir: e.dir });
        }
        if (hits.length < 2) continue;
        hits.sort((p, q) => p.x - q.x);
        let winding = 0, start = 0;
        for (const h of hits) {
          const was = winding;
          winding += h.dir;
          if (was === 0 && winding !== 0) start = h.x;
          else if (was !== 0 && winding === 0) span(start, h.x);
        }
      }
      const base = row * this.width;
      for (let x = xs0; x < xs1; x++) if (acc[x] > 0) this.blend(base + x, color, Math.min(1, acc[x]));
    }
  }

  /** A line through points, as width-wide quads (each made positive, so overlaps join instead of cancelling). */
  stroke(points: readonly Pt[], width: number, color: Rgba, closed = false) {
    const quads: Pt[][] = [];
    const n = closed ? points.length : points.length - 1;
    for (let i = 0; i < n; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
      if (!len) continue;
      const nx = (-dy / len) * width / 2, ny = (dx / len) * width / 2;
      // a little overlap at the joints so polylines don't show seams
      const ex = (dx / len) * width / 4, ey = (dy / len) * width / 4;
      const q: Pt[] = [[a[0] + nx - ex, a[1] + ny - ey], [b[0] + nx + ex, b[1] + ny + ey], [b[0] - nx + ex, b[1] - ny + ey], [a[0] - nx - ex, a[1] - ny - ey]];
      let area = 0;
      for (let j = 0; j < 4; j++) area += q[j][0] * q[(j + 1) % 4][1] - q[(j + 1) % 4][0] * q[j][1];
      quads.push(area < 0 ? q.reverse() : q);
    }
    if (quads.length) this.fill(quads, color);
  }

  /** The image as PNG bytes (8-bit RGB). */
  async png(): Promise<Uint8Array> {
    const { width, height } = this;
    const raw = new Uint8Array((width * 3 + 1) * height);
    for (let y = 0; y < height; y++) {
      const row = y * (width * 3 + 1);
      for (let x = 0; x < width * 3; x++) raw[row + 1 + x] = Math.round(Math.max(0, Math.min(255, this.rgb[y * width * 3 + x])));
    }
    const ihdr = new Uint8Array(13);
    const view = new DataView(ihdr.buffer);
    view.setUint32(0, width);
    view.setUint32(4, height);
    ihdr.set([8, 2, 0, 0, 0], 8);
    const idat = await deflate(raw);
    return concat([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", new Uint8Array(0))]);
  }
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Response(data as Uint8Array<ArrayBuffer>).body!.pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

let crcTable: Uint32Array | undefined;
function crc32(bytes: Uint8Array) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function concat(parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

export function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** An opaque colour from hex (#rgb, #rrggbb). */
export function rgb(hex: string): Rgb {
  const [r, g, b] = rgba(hex);
  return [r, g, b];
}

/** A CSS-ish colour: hex (#rgb, #rrggbb) with an optional alpha. */
export function rgba(hex: string, alpha = 1): Rgba {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16), alpha];
}
