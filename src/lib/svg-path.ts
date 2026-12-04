import type { GlyphPath, PathNode } from "../types/font";
import { uid } from "./id";

/**
 * SVG path data <-> glyph skeleton paths, in font units with y pointing up (baseline at 0).
 * Agents and people both know SVG paths, so they're the way letters are read and written over MCP.
 * Supports M L H V C S Q T A Z, absolute and relative. Quadratics and arcs become cubics.
 */

const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/y;

/** Limits, so no input can stall the editor: length, commands, and how far any point may sit from the origin. */
export const PATH_LIMITS = { chars: 20_000, commands: 2_000, coordinate: 4_000 };

function tokenize(d: string): (string | number)[] {
  if (d.length > PATH_LIMITS.chars) throw new Error(`Path data is too long (${d.length} characters, at most ${PATH_LIMITS.chars})`);
  const out: (string | number)[] = [];
  let i = 0;
  while (i < d.length) {
    const c = d[i];
    if (/[\s,]/.test(c)) { i++; continue; }
    if (/[MmLlHhVvCcSsQqTtAaZz]/.test(c)) { out.push(c); i++; continue; }
    NUMBER.lastIndex = i;
    const m = NUMBER.exec(d);
    if (!m) throw new Error(`Unexpected "${c}" in path data at ${i}`);
    const value = Number(m[0]);
    if (!Number.isFinite(value) || Math.abs(value) > 1e6) throw new Error(`Path data has an out-of-range number "${m[0]}"`);
    out.push(value);
    i = NUMBER.lastIndex;
  }
  return out;
}

/** An SVG elliptical arc as cubic segments (endpoint parameterization, per the SVG spec). */
function arcToCubics(x1: number, y1: number, rx: number, ry: number, angle: number, large: boolean, sweep: boolean, x2: number, y2: number): number[][] {
  if (rx === 0 || ry === 0) return [[x1, y1, x2, y2, x2, y2]];
  const phi = (angle * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const xp = cos * dx + sin * dy, yp = -sin * dx + cos * dy;
  rx = Math.abs(rx); ry = Math.abs(ry);
  const lambda = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
  if (lambda > 1) { rx *= Math.sqrt(lambda); ry *= Math.sqrt(lambda); }
  const sign = large === sweep ? -1 : 1;
  const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp;
  const co = sign * Math.sqrt(Math.max(0, num / (rx * rx * yp * yp + ry * ry * xp * xp)));
  const cxp = (co * rx * yp) / ry, cyp = (-co * ry * xp) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2, cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
  let dt = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9));
  const step = dt / n, k = (4 / 3) * Math.tan(step / 4);
  const point = (t: number) => [cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos];
  const deriv = (t: number) => [-rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos];
  const out: number[][] = [];
  for (let i = 0; i < n; i++) {
    const a = t1 + i * step, b = a + step;
    const [ax, ay] = point(a), [bx, by] = point(b), [dax, day] = deriv(a), [dbx, dby] = deriv(b);
    out.push([ax + k * dax, ay + k * day, bx - k * dbx, by - k * dby, bx, by]);
  }
  return out;
}

/** Parses path data into skeleton paths: each subpath is one stroke (or one filled shape). */
export function parsePathData(d: string, kind: GlyphPath["kind"] = "stroke"): GlyphPath[] {
  const t = tokenize(d);
  const paths: GlyphPath[] = [];
  let nodes: PathNode[] = [];
  let closed = false;
  let x = 0, y = 0, startX = 0, startY = 0;
  let lastCtrl = null as [number, number] | null;
  let lastQuad = null as [number, number] | null;
  let cmd = "";
  let i = 0;
  const num = () => {
    const v = t[i++];
    if (typeof v !== "number") throw new Error(`Path data: expected a number after "${cmd}"`);
    return v;
  };
  const flush = () => {
    if (nodes.length >= 2 || (nodes.length === 1 && kind === "stroke")) {
      if (closed && nodes.length > 2) {
        const first = nodes[0], last = nodes[nodes.length - 1];
        if (Math.hypot(first.x - last.x, first.y - last.y) < 0.01) {
          if (last.hi) first.hi = last.hi;
          nodes.pop();
        }
      }
      paths.push({ id: uid(), kind, closed: closed && nodes.length > 2, nodes });
    }
    nodes = [];
    closed = false;
  };
  const lineTo = (nx: number, ny: number) => { nodes.push({ x: nx, y: ny }); x = nx; y = ny; };
  const curveTo = (c1x: number, c1y: number, c2x: number, c2y: number, nx: number, ny: number) => {
    const prev = nodes[nodes.length - 1] ?? (nodes.push({ x, y }), nodes[0]);
    prev.ho = [c1x - prev.x, c1y - prev.y];
    nodes.push({ x: nx, y: ny, hi: [c2x - nx, c2y - ny] });
    x = nx; y = ny;
  };
  let commands = 0;
  while (i < t.length) {
    if (++commands > PATH_LIMITS.commands) throw new Error(`Path data has too many commands (at most ${PATH_LIMITS.commands})`);
    if (typeof t[i] === "string") cmd = t[i++] as string;
    else if (!cmd) throw new Error("Path data must start with a command such as M");
    else if (cmd === "Z" || cmd === "z") throw new Error("Path data: a number can't follow Z; start the next part with M");
    const rel = cmd === cmd.toLowerCase() && cmd !== "z" ? true : false;
    const C = cmd.toUpperCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    if (C !== "C" && C !== "S") lastCtrl = null;
    if (C !== "Q" && C !== "T") lastQuad = null;
    switch (C) {
      case "M": {
        flush();
        const nx = num() + ox, ny = num() + oy;
        nodes.push({ x: nx, y: ny });
        x = startX = nx; y = startY = ny;
        cmd = rel ? "l" : "L"; // further pairs are lines
        break;
      }
      case "L": lineTo(num() + ox, num() + oy); break;
      case "H": lineTo(num() + ox, y); break;
      case "V": lineTo(x, num() + oy); break;
      case "C": { const a = num() + ox, b = num() + oy, c = num() + ox, e = num() + oy; curveTo(a, b, c, e, num() + ox, num() + oy); lastCtrl = [c, e]; break; }
      case "S": {
        const [rx, ry]: [number, number] = lastCtrl ? [2 * x - lastCtrl[0], 2 * y - lastCtrl[1]] : [x, y];
        const c = num() + ox, e = num() + oy;
        curveTo(rx, ry, c, e, num() + ox, num() + oy);
        lastCtrl = [c, e];
        break;
      }
      case "Q": {
        const qx = num() + ox, qy = num() + oy, nx = num() + ox, ny = num() + oy;
        curveTo(x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), nx + (2 / 3) * (qx - nx), ny + (2 / 3) * (qy - ny), nx, ny);
        lastQuad = [qx, qy];
        break;
      }
      case "T": {
        const reflected: [number, number] = lastQuad ? [2 * x - lastQuad[0], 2 * y - lastQuad[1]] : [x, y];
        const qx: number = reflected[0], qy: number = reflected[1];
        const nx = num() + ox, ny = num() + oy;
        curveTo(x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), nx + (2 / 3) * (qx - nx), ny + (2 / 3) * (qy - ny), nx, ny);
        lastQuad = [qx, qy];
        break;
      }
      case "A": {
        const rx = num(), ry = num(), rot = num(), large = num() !== 0, sweep = num() !== 0;
        if (Math.abs(rx) > PATH_LIMITS.coordinate * 2 || Math.abs(ry) > PATH_LIMITS.coordinate * 2) throw new Error("Path data: an arc radius is far too large");
        const nx = num() + ox, ny = num() + oy;
        if (!nodes.length) nodes.push({ x, y });
        for (const [a, b, c, e, f, g] of arcToCubics(x, y, rx, ry, rot, large, sweep, nx, ny)) curveTo(a, b, c, e, f, g);
        break;
      }
      case "Z": {
        closed = true;
        x = startX; y = startY;
        flush();
        break;
      }
      default: throw new Error(`Unsupported path command "${cmd}"`);
    }
  }
  flush();
  checkNodes(paths);
  return paths;
}

const r = (v: number) => String(Math.round(v * 10) / 10);

/** One skeleton path as absolute SVG path data (y up). */
export function pathToData(path: GlyphPath): string {
  const n = path.nodes;
  if (!n.length) return "";
  let d = `M${r(n[0].x)} ${r(n[0].y)}`;
  const seg = (a: PathNode, b: PathNode) => {
    if (!a.ho && !b.hi) return ` L${r(b.x)} ${r(b.y)}`;
    const c1 = [a.x + (a.ho?.[0] ?? 0), a.y + (a.ho?.[1] ?? 0)], c2 = [b.x + (b.hi?.[0] ?? 0), b.y + (b.hi?.[1] ?? 0)];
    return ` C${r(c1[0])} ${r(c1[1])} ${r(c2[0])} ${r(c2[1])} ${r(b.x)} ${r(b.y)}`;
  };
  for (let i = 1; i < n.length; i++) d += seg(n[i - 1], n[i]);
  if (path.closed) {
    const a = n[n.length - 1], b = n[0];
    // a straight closing side is implied by Z
    d += (a.ho || b.hi ? seg(a, b) : "") + " Z";
  }
  return d;
}

/** Every point and handle finite and inside the letter area, so later geometry can't blow up. */
export function checkNodes(paths: GlyphPath[]) {
  const lim = PATH_LIMITS.coordinate;
  for (const p of paths) for (const n of p.nodes) {
    const points: [number, number][] = [[n.x, n.y]];
    if (n.hi) points.push([n.x + n.hi[0], n.y + n.hi[1]]);
    if (n.ho) points.push([n.x + n.ho[0], n.y + n.ho[1]]);
    for (const [x, y] of points) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("Path data has a coordinate that isn't a finite number");
      if (Math.abs(x) > lim || Math.abs(y) > lim) throw new Error(`A point or handle at (${Math.round(x)}, ${Math.round(y)}) is far outside the letter area; use font units with the baseline at y=0 and y pointing up`);
    }
  }
}
