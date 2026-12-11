import { newDoc } from "../../src/lib/font/doc";
import { compileGlyph, layoutText } from "../../src/lib/glyphs/compile";
import { CHARSET } from "../../src/constants/charset";
import { PRESETS } from "../../src/constants/defaults";
import { strokeFromInk, contourToPath } from "../../src/lib/glyphs/fit";

const doc = newDoc("Test", "template");
let t0 = performance.now();
const problems: string[] = [];
for (const ch of CHARSET) {
  const g = compileGlyph(doc, ch);
  if (!g || !g.contours.length) problems.push("empty " + ch);
  else if (g.advance < 60 || g.advance > 1400) problems.push(`odd advance ${ch} ${g.advance}`);
}
console.log("default compile ms", (performance.now() - t0).toFixed(1), "glyphs", CHARSET.length);
for (const pr of PRESETS) {
  const d = { ...doc, params: { ...doc.params, ...pr.params } };
  t0 = performance.now();
  for (const ch of CHARSET) {
    const g = compileGlyph(d, ch);
    if (!g || !g.contours.length) problems.push(pr.name + " empty " + ch);
  }
  console.log(pr.name, "ms", (performance.now() - t0).toFixed(1));
}
// counters: o must have a hole, e must have one
for (const ch of ["o", "O", "a", "e", "8", "B"]) {
  const g = compileGlyph(doc, ch)!;
  console.log(ch, "contours", g.contours.length, "advance", g.advance, "pts", g.contours.reduce((s, c) => s + c.length, 0));
}
const ink = Array.from({ length: 80 }, (_, i) => ({ x: 100 + Math.cos(i / 12) * 150, y: 250 + Math.sin(i / 12) * 220, p: 0.4 + 0.3 * Math.sin(i / 9) }));
const s = strokeFromInk(ink);
console.log("ink nodes", s?.nodes.length);
const o = compileGlyph(doc, "o")!;
const fitted = o.contours.map((c) => contourToPath(c));
console.log("fit o nodes", fitted.map((f) => f?.nodes.length));
console.log("layout", layoutText(doc, "Handgloves").width);
console.log(problems.length ? problems.join("\n") : "no problems");
