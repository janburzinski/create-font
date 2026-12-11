import { newDoc, customGlyph } from "../../src/lib/font/doc";
import { fitToGuides } from "../../src/lib/glyphs/fit-guides";
import { compileGlyph } from "../../src/lib/glyphs/compile";
import { strokeFromInk } from "../../src/lib/glyphs/fit";
import { boxMap, dragBox, metricCands } from "../../src/lib/glyphs/transform";

const doc = newDoc("Fit", "blank");
const ring = (cx: number, cy: number, rx: number, ry: number) => Array.from({ length: 50 }, (_, i) => ({ x: cx + rx * Math.cos((i / 49) * 6.6), y: cy + ry * Math.sin((i / 49) * 6.6) }));
const line = (x0: number, y0: number, x1: number, y1: number) => Array.from({ length: 12 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / 11, y: y0 + ((y1 - y0) * i) / 11 }));
// sloppy handwriting: wrong sizes and floating off the baseline
doc.glyphs.o = customGlyph([strokeFromInk(ring(200, 300, 150, 190))!], "hand");
doc.glyphs.l = customGlyph([strokeFromInk(line(100, 40, 100, 600))!], "hand");
doc.glyphs.p = customGlyph([strokeFromInk(line(0, 380, 0, -100))!, strokeFromInk(ring(120, 280, 110, 100))!], "hand");
doc.glyphs.i = customGlyph([strokeFromInk(line(0, 60, 0, 300))!, strokeFromInk([{ x: 0, y: 420 }])!], "hand");
doc.glyphs.H = customGlyph([strokeFromInk(line(0, 80, 0, 500))!, strokeFromInk(line(300, 80, 300, 500))!, strokeFromInk(line(0, 300, 300, 300))!], "hand");
const { doc: out, fitted } = fitToGuides(doc, ["o", "l", "p", "i", "H"]);
console.log("fitted", fitted.join(""));
for (const c of ["o", "l", "p", "i", "H"]) {
  const g = compileGlyph(out, c)!;
  console.log(c, "ink y", Math.round(g.bounds!.minY), "→", Math.round(g.bounds!.maxY));
}
// a corner drag that should snap the top edge onto the x-height
const b0 = { minX: 0, maxX: 300, minY: 0, maxY: 430 };
const r = dragBox(b0, "ne", 30, 64, { shift: false, fromCenter: false }, { xs: [], ys: metricCands(out), threshold: 10 });
console.log("snap", JSON.stringify(r.box), r.guides.map((g) => g.label).join(","));
const m = boxMap(b0, r.box, 0);
console.log("map top-left", m([0, 430]), "map origin", m([0, 0]));
