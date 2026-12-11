/**
 * Exported curves vs. the compiled outlines they replace, for every glyph of every preset:
 * how far apart they get (both ways), how much ink changes, and how many nodes remain.
 * Usage: bun scripts/checks/curve-check.ts [--verbose]
 */
import { newDoc } from "../../src/lib/font/doc";
import { compileGlyph } from "../../src/lib/glyphs/compile";
import { fitContour, inWholeUnits } from "../../src/lib/glyphs/curve-fit";
import { PRESETS } from "../../src/constants/defaults";
import { CHARSET } from "../../src/constants/charset";
import type { Vec } from "../../src/types/font";
import type { FittedContour } from "../../src/types/glyphs";

// font units, as exported: fit tolerance (0.4) + rounding to whole units (up to 0.71 diagonally)
// + the polygon's own chords; a thousandth of the em, far below anything visible
const MAX_DISTANCE = 1.25;
// The outline's points lie on the pen's true shape; the straight edges between them cut inside it.
// So the fit is judged by how close it passes to those points, not by the polygon's area.
const MAX_POINT_DISTANCE = 0.5; // from any outline point to the fitted curves, before rounding

function sample(c: FittedContour): Vec[] {
  const out: Vec[] = [c.start];
  let pen = c.start;
  for (const s of c.segments) {
    if (s.kind === "line") {
      for (let i = 1; i <= 8; i++) out.push([pen[0] + (s.to[0] - pen[0]) * (i / 8), pen[1] + (s.to[1] - pen[1]) * (i / 8)]);
    } else {
      // about every 2 units, so the sampled polyline itself stays far inside the limits checked
      const reach = Math.hypot(s.c1[0] - pen[0], s.c1[1] - pen[1]) + Math.hypot(s.c2[0] - s.c1[0], s.c2[1] - s.c1[1]) + Math.hypot(s.to[0] - s.c2[0], s.to[1] - s.c2[1]);
      const steps = Math.max(8, Math.ceil(reach / 2));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps, mt = 1 - t;
        const a = mt * mt * mt, b = 3 * mt * mt * t, cc = 3 * mt * t * t, d = t * t * t;
        out.push([a * pen[0] + b * s.c1[0] + cc * s.c2[0] + d * s.to[0], a * pen[1] + b * s.c1[1] + cc * s.c2[1] + d * s.to[1]]);
      }
    }
    pen = s.to;
  }
  return out;
}

function toSegment(p: Vec, a: Vec, b: Vec) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

function toPolygon(p: Vec, poly: Vec[]) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) best = Math.min(best, toSegment(p, poly[i], poly[(i + 1) % poly.length]));
  return best;
}

const area = (poly: Vec[]) => {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]);
  return -a / 2;
};

const perimeter = (poly: Vec[]) => poly.reduce((sum, p, i) => sum + Math.hypot(poly[(i + 1) % poly.length][0] - p[0], poly[(i + 1) % poly.length][1] - p[1]), 0);

const verbose = process.argv.includes("--verbose");
let worst = { distance: 0, where: "" }, worstShift = { shift: 0, where: "" };
let worstBaseline = 0;
let worstPoint = { distance: 0, where: "" };
let polygonPoints = 0, nodes = 0, curves = 0, lines = 0, failures = 0, contours = 0;
const t0 = performance.now();
let fitMs = 0;
for (const preset of PRESETS) {
  const doc = newDoc(preset.name, "template");
  Object.assign(doc.params, preset.params);
  for (const ch of CHARSET) {
    const g = compileGlyph(doc, ch);
    if (!g) continue;
    for (let poly of g.contours) {
      contours++;
      const f0 = performance.now();
      // measured where the exporter puts it: moved by the glyph's offset, then rounded
      poly = poly.map(([x, y]) => [x + g.dx, y] as Vec);
      const exactFit = fitContour(poly);
      const fitted = exactFit && inWholeUnits(exactFit);
      fitMs += performance.now() - f0;
      if (!fitted) { failures++; if (verbose) console.log("no fit", preset.name, ch, poly.length); continue; }
      polygonPoints += poly.length;
      nodes += fitted.segments.length;
      for (const s of fitted.segments) s.kind === "curve" ? curves++ : lines++;
      const curve = sample(fitted);
      let d = 0;
      for (const p of curve) d = Math.max(d, toPolygon(p, poly));
      for (const p of poly) d = Math.max(d, toPolygon(p, curve));
      if (d > worst.distance) worst = { distance: d, where: preset.name + " " + ch };
      // the fit itself, before rounding to whole units (rounding moves long edges a little; the old export did too)
      const exact = sample(exactFit!);
      let pointDistance = 0;
      for (const p of poly) pointDistance = Math.max(pointDistance, toPolygon(p, exact));
      if (pointDistance > worstPoint.distance) worstPoint = { distance: pointDistance, where: preset.name + " " + ch };
      const shift = (Math.abs(area(exact)) - Math.abs(area(poly))) / perimeter(poly);
      const rounded = poly.map(([x, y]) => [Math.round(x), Math.round(y)] as Vec);
      worstBaseline = Math.max(worstBaseline, Math.abs(Math.abs(area(rounded)) - Math.abs(area(poly))) / perimeter(poly));
      if (Math.abs(shift) > Math.abs(worstShift.shift)) worstShift = { shift, where: preset.name + " " + ch };
      if (verbose && d > MAX_DISTANCE) console.log("far", preset.name, ch, d.toFixed(2));
    }
  }
}
console.log(JSON.stringify({
  contours, failures,
  worstDistance: +worst.distance.toFixed(3), at: worst.where,
  worstPointDistance: +worstPoint.distance.toFixed(3), pointAt: worstPoint.where,
  areaShift: +worstShift.shift.toFixed(3), shiftAt: worstShift.where, oldExportRoundingShift: +worstBaseline.toFixed(3),
  pointsBefore: polygonPoints, nodesAfter: nodes, curves, lines,
  fitMs: +fitMs.toFixed(0), totalMs: +(performance.now() - t0).toFixed(0),
}));
if (failures || worst.distance > MAX_DISTANCE || worstPoint.distance > MAX_POINT_DISTANCE) {
  console.error("curve check failed");
  process.exit(1);
}
console.log("curve check ok");
