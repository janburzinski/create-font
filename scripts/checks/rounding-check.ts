import assert from "node:assert/strict";
import { compileGlyph, resolveSkeleton } from "../../src/lib/glyphs/compile";
import { newDoc } from "../../src/lib/font/doc";
import { buildFont } from "../../src/lib/export/otf";
import { bowlCurves, bowlDot, bowlShapeAt, cornerDot, cornerRadiusAt, roundCorners, roundnessFactor, roundnessForFactor, shapeBowl, sharpCorners } from "../../src/lib/glyphs/rounding";

const doc = newDoc("Rounding", "template");
doc.params = { ...doc.params, join: "miter", cap: "flat" };
const count = (ch: string) => sharpCorners(resolveSkeleton(doc, ch) ?? []).length;
for (const ch of ["L", "E", "V", "Z", "N"]) console.log(ch, "sharp corners:", count(ch));
assert(count("L") >= 1 && count("V") >= 1 && count("Z") >= 2, "corners found on angular letters");
assert.equal(count("O"), 0, "an O has no sharp corners");
for (const ch of ["O", "o", "d", "b"]) console.log(ch, "bowl curves:", bowlCurves(resolveSkeleton(doc, ch) ?? []).length);
assert.equal(bowlCurves(resolveSkeleton(doc, "O") ?? []).length, 4, "four quarter curves on an O");

// round trips
const L = sharpCorners(resolveSkeleton(doc, "L")!)[0];
for (const r of [0, 10, 40]) assert.equal(cornerRadiusAt(L, cornerDot(L, r, 15), 15), Math.min(r, Math.round(L.maxRadius)), "corner dot round trip " + r);
const q = bowlCurves(resolveSkeleton(doc, "O")!)[0];
for (const s of [0.3, 0.55, 0.9]) assert(Math.abs(bowlShapeAt(q, bowlDot(q, s)) - s) < 1e-9, "bowl dot round trip " + s);
assert(Math.abs(q.shape - 0.5523 * roundnessFactor(0.5)) < 0.01, "template O is an ellipse at roundness 0.5: " + q.shape);
for (const r of [0, 0.3, 0.5, 0.8, 1]) assert.equal(roundnessForFactor(roundnessFactor(r)), r, "roundness mapping round trip " + r);

// rounding changes the outline and only where asked
const before = compileGlyph(doc, "E")!;
const plainKey = JSON.stringify(before.contours);
doc.glyphs.E = { ...doc.glyphs.E, cornerRadius: 40 };
const after = compileGlyph(doc, "E")!;
assert.notEqual(JSON.stringify(after.contours), plainKey, "a rounded E draws differently");
assert.deepEqual(after.skeleton.map((p) => p.nodes.length), before.skeleton.map((p) => p.nodes.length), "the editable skeleton keeps its points");
const rounded = roundCorners(resolveSkeleton(doc, "E")!, 40);
console.log("E nodes", resolveSkeleton(doc, "E")!.map((p) => p.nodes.length), "→ drawn with", rounded.map((p) => p.nodes.length));
const oSk = resolveSkeleton(doc, "O")!;
assert(roundCorners(oSk, 40).every((p, i) => p === oSk[i]), "nothing to round on an O: paths are left as they are");

// one curve only
const o = resolveSkeleton(doc, "o")!;
const curves = bowlCurves(o);
const reshaped = bowlCurves(shapeBowl(o, curves[0], 0.95));
assert(Math.abs(reshaped[0].shape - 0.95) < 1e-6 && Math.abs(reshaped[1].shape - curves[1].shape) < 1e-9, "shift edits a single curve");

// a rounded font is still a valid font
const buf = buildFont(doc);
await Bun.write("/private/var/folders/b2/sk0c065j5kzg4n9k5fqwsktw0000gn/T/opencode/rounded.otf", buf);
console.log("rounding checks passed; rounded OTF bytes", buf.byteLength);
