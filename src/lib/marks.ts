import type { FontDoc, GlyphPath, PathNode } from "../types/font";
import { boundsOf, flattenPath } from "./geometry";
import { appendArc } from "./template";

/** Accents and the other small marks that composite letters add to their base letter. */
export type Mark =
  | "dieresis" | "acute" | "grave" | "circumflex" | "caron" | "tilde" | "ring" | "macron" | "breve"
  | "dot" | "doubleacute" | "cedilla" | "commabelow" | "commaabove" | "ogonek" | "caronright" | "slash" | "stroke" | "bar";

type Box = { minX: number; maxX: number; minY: number; maxY: number };

const line = (id: string, ...points: [number, number][]): GlyphPath => ({
  id, kind: "stroke", closed: false, nodes: points.map(([x, y]) => ({ x, y })),
});

function ellipse(id: string, cx: number, cy: number, rx: number, ry: number, kind: GlyphPath["kind"]): GlyphPath {
  const nodes: PathNode[] = [];
  appendArc(nodes, cx, cy, rx, ry, 90, 450, 1);
  const last = nodes.pop()!;
  nodes[0].hi = last.hi;
  return { id, kind, closed: true, nodes };
}

/** Where marks above the letter sit: clear of its ink, and no lower than a common line per case. */
function above(b: Box | null, doc: FontDoc, upper: boolean, h: number) {
  const metric = upper ? doc.metrics.capHeight + 90 + h : doc.metrics.xHeight + 100 + h;
  const top = b ? b.maxY + h + 80 + h : metric;
  return Math.max(metric, top);
}

/** The base letter's ink bottom, centre and edges, from its skeleton. */
function frame(base: GlyphPath[]): Box | null {
  // the curves themselves, not just their points: a hand-drawn bowl can bulge past its nodes
  return boundsOf(base.map((p) => flattenPath(p)));
}

/** The paths a mark adds to the base letter's skeleton. */
export function markPaths(mark: Mark, base: GlyphPath[], doc: FontDoc, upper: boolean): GlyphPath[] {
  const paths = drawMark(mark, base, doc, upper);
  // Heavy pens draw accents thinner than stems, as heavy typefaces do; up to ~110 units they match.
  const thin = Math.min(1, Math.max(0.55, 110 / doc.params.weight));
  if (thin === 1) return paths;
  return paths.map((p) => (p.kind === "stroke" ? { ...p, nodes: p.nodes.map((n) => ({ ...n, w: thin })) } : p));
}

function drawMark(mark: Mark, base: GlyphPath[], doc: FontDoc, upper: boolean): GlyphPath[] {
  const b = frame(base);
  const h = doc.params.weight / 2;
  const cx = b ? (b.minX + b.maxX) / 2 : 0;
  const y = above(b, doc, upper, h);
  // the mark's own size: a little flatter on capitals, which have less room above,
  // and larger with a heavier pen so a short stroke never shrinks to a blob
  const tall = (upper ? 100 : 130) + h * 0.9;
  const half = Math.max(upper ? 70 : 80, h * 1.5);
  const id = (i = 0) => `mark:${mark}:${i}`;
  const bottom = b ? b.minY : h;
  switch (mark) {
    case "dieresis": {
      // kept exactly as before marks were general, so existing letters don't move
      const gap = Math.max(80, h * 1.8 + 30);
      return [-1, 1].map((s) => ({ ...ellipse("mark" + s, cx + s * gap, y, h * 1.15, h * 1.15, "fill") }));
    }
    case "dot":
      return [ellipse(id(), cx, y, h * 1.15, h * 1.15, "fill")];
    case "acute":
      return [line(id(), [cx - half * 0.45, y - h * 0.4], [cx + half * 0.55, y + tall - h])];
    case "grave":
      return [line(id(), [cx + half * 0.45, y - h * 0.4], [cx - half * 0.55, y + tall - h])];
    case "doubleacute":
      return [-1, 1].map((s, i) => line(id(i), [cx + s * half * 0.55 - half * 0.35, y - h * 0.4], [cx + s * half * 0.55 + half * 0.35, y + tall - h]));
    case "circumflex":
      return [line(id(), [cx - half, y - h * 0.3], [cx, y + tall - h], [cx + half, y - h * 0.3])];
    case "caron":
      return [line(id(), [cx - half, y + tall - h], [cx, y - h * 0.3], [cx + half, y + tall - h])];
    case "macron":
      return [line(id(), [cx - half, y + tall * 0.35 - h], [cx + half, y + tall * 0.35 - h])];
    case "breve": {
      const nodes: PathNode[] = [];
      appendArc(nodes, cx, y + tall - h, half, tall - h * 0.6, 200, 340, 1);
      return [{ id: id(), kind: "stroke", closed: false, nodes }];
    }
    case "ring": {
      const r = Math.max(tall * 0.42, h * 1.7);
      return [ellipse(id(), cx, y - h + r + h, r, r, "stroke")];
    }
    case "tilde": {
      const lo = y - h * 0.2, hi = y + tall * 0.55 - h * 0.2;
      return [{
        id: id(), kind: "stroke", closed: false, nodes: [
          { x: cx - half, y: lo, ho: [half * 0.45, (hi - lo) * 1.1] },
          { x: cx, y: (lo + hi) / 2, hi: [-half * 0.35, 0], ho: [half * 0.35, 0] },
          { x: cx + half, y: hi, hi: [-half * 0.45, -(hi - lo) * 1.1] },
        ],
      }];
    }
    case "cedilla": {
      const top = bottom + h * 0.5;
      return [{
        id: id(), kind: "stroke", closed: false, nodes: [
          { x: cx + 10, y: top },
          { x: cx + 10, y: -40, ho: [95, 0] },
          { x: cx - 60, y: -180, hi: [120, 0] },
        ],
      }];
    }
    case "commaabove":
      // Latvian ģ: a turned comma, its dot below and the tail rising to the right
      return [ellipse(id(0), cx, y + h * 0.5, h * 1.1, h * 1.1, "fill"), line(id(1), [cx - h * 0.2, y + h * 0.5], [cx + h * 0.6 + 20, y + tall - h])];
    case "commabelow":
      return [line(id(), [cx + h * 0.4, -60 - h * 0.6], [cx - h * 0.6, -200])];
    case "ogonek": {
      const x = (b ? b.maxX : 0) - h * 0.2;
      return [{
        id: id(), kind: "stroke", closed: false, nodes: [
          { x, y: bottom + h * 0.3, ho: [-110, -90] },
          { x: x + 50, y: -190, hi: [-90, 0] },
        ],
      }];
    }
    case "caronright": {
      // the Czech and Slovak caron beside the top of the stem, drawn like an apostrophe
      const top = base.flatMap((p) => p.nodes).reduce<PathNode | null>((best, n) => (!best || n.y > best.y ? n : best), null);
      const x = (top ? top.x : 0) + h * 2 + 50;
      const topY = top ? top.y : doc.metrics.ascender;
      return [line(id(), [x + h * 0.4, topY], [x - h * 0.5, topY - 150])];
    }
    case "slash": {
      // through a round letter: corner to corner, a little past the bowl
      if (!b) return [];
      return [line(id(), [b.minX - 10, b.minY - 40], [b.maxX + 10, b.maxY + 40])];
    }
    case "stroke": {
      // across a stem: Polish ł and Ł
      const x = b ? b.minX : 0;
      const mid = b ? (b.minY + b.maxY) * (upper ? 0.48 : 0.52) : 300;
      return [line(id(), [x - 90 - h * 0.3, mid - 60], [x + 100 + h * 0.3, mid + 70])];
    }
    case "bar": {
      // across a stem: Croatian đ (near the top of the bowl's stem) and Đ (through the left stem)
      if (!b) return [];
      if (upper) return [line(id(), [b.minX - 70, (b.minY + b.maxY) / 2], [b.minX + 170, (b.minY + b.maxY) / 2])];
      const yBar = doc.metrics.ascender * 0.8;
      return [line(id(), [b.maxX - 130, yBar], [b.maxX + 70, yBar])];
    }
  }
}
