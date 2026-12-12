/**
 * Point snapping: onto other points, onto other strokes' centre lines (and where they cross a guide), else per axis.
 * Usage: bun scripts/checks/snap-check.ts
 */
import assert from "node:assert/strict";
import { dragBox, lockAngle, snapAlongRay, snapPointDelta } from "../../src/lib/glyphs/transform";
import type { SnapSet } from "../../src/types/glyphs";
import type { Vec } from "../../src/types/font";
import { inverseNode, transformSkeleton } from "../../src/lib/glyphs/geometry";
import { DEFAULT_PARAMS } from "../../src/constants/defaults";

// a diagonal stem from (0,0) to (200,400), a node at (300,100), the x-height at 250 and the baseline at 0
const diagonal: Vec[] = Array.from({ length: 21 }, (_, i) => [i * 10, i * 20]);
const snap: SnapSet = {
  xs: [{ at: 300 }],
  ys: [{ at: 0, label: "baseline" }, { at: 250, label: "x-height" }, { at: 100 }],
  points: [{ at: [300, 100], path: 1 }],
  lines: [{ points: diagonal, path: 0 }],
  threshold: 6,
  pointThreshold: 9,
};
const land = (from: Vec, to: Vec) => {
  const { delta, guides } = snapPointDelta(from, [to[0] - from[0], to[1] - from[1]], snap);
  return { at: [from[0] + delta[0], from[1] + delta[1]], guides };
};
const near = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6;

// 1. near another point: exactly on it
let r = land([500, 500], [304, 96]);
assert.ok(near(r.at, [300, 100]), "lands on the point");
assert.equal(r.guides[0].axis, "point");
assert.equal((r.guides[0] as { on: string }).on, "node");

// 2. near the diagonal, away from guides: on the line, at the closest spot
r = land([500, 500], [125, 180]); // (90,180) is on the line; 125 is too far
assert.equal(r.guides.length === 0 || r.guides[0].axis !== "point", true, "too far from the line: no line snap");
r = land([500, 500], [76, 160]); // closest spot on the line: (78.4, 156.8), about 3.6 away
assert.equal((r.guides[0] as { on: string }).on, "path");
assert.ok(Math.abs(r.at[1] - 2 * r.at[0]) < 1e-6, "on the line");
assert.ok(Math.hypot(r.at[0] - 76, r.at[1] - 160) < 9, "close to where it was dropped");

// 3. near the diagonal and the x-height: where they cross, with both guides shown
r = land([500, 500], [129, 252]);
assert.ok(near(r.at, [125, 250]), "lands where the line crosses the x-height " + r.at);
assert.deepEqual(r.guides.map((g) => g.axis), ["point", "y"]);
assert.equal((r.guides[1] as { label?: string }).label, "x-height");

// 4. nothing near: per-axis snapping as before
r = land([500, 500], [400, 252]);
assert.ok(near(r.at, [400, 250]), "x-height only");
assert.deepEqual(r.guides.map((g) => g.axis), ["y"]);

// 5. free: no points or lines given behaves like the old axis-only snap
const { delta } = snapPointDelta([0, 0], [302, 98], { xs: snap.xs, ys: snap.ys, threshold: 6 });
assert.deepEqual(delta, [300, 100]);

// 6. a placed point is drawn where it was placed, with width, slant and wobble all on
const params = { ...DEFAULT_PARAMS, width: 0.9, slant: 12, wobble: 18 };
for (const [pi, ni] of [[0, 0], [2, 3], [5, 1]]) {
  const target: Vec = [321.5, 187.25];
  const [x, y] = inverseNode(params, "H", pi, ni, ...target);
  const paths = Array.from({ length: pi + 1 }, (_, p) => ({ id: "p" + p, kind: "stroke" as const, closed: false, nodes: Array.from({ length: ni + 1 }, () => ({ x, y })) }));
  const drawn = transformSkeleton(paths, params, "H")[pi].nodes[ni];
  assert.ok(Math.hypot(drawn.x - target[0], drawn.y - target[1]) < 1e-9, `round trip at ${pi},${ni}`);
}

// 7. ⇧: the nearest of eight directions, projected
const close = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9;
assert.ok(close(lockAngle([100, 8]).delta, [100, 0]), "near horizontal");
assert.ok(close(lockAngle([-6, 90]).delta, [0, 90]), "near vertical");
const diag = lockAngle([100, 90]);
assert.ok(close(diag.delta, [95, 95]), "45° keeps the projection " + diag.delta);
assert.ok(close(lockAngle([-80, -88]).delta, [-84, -84]), "225°");

// 8. along the locked line, snaps only to spots on it: where it meets the x-height, the diagonal stroke, a point on it
let s8 = snapAlongRay([0, 0], diag.dir, Math.hypot(247, 247), { xs: [], ys: snap.ys, threshold: 6 }); // heading for (247,247); x-height at 250
assert.ok(Math.abs(s8.t * diag.dir[1] - 250) < 1e-6 && s8.guides.some((g) => g.axis === "y"), "meets the x-height on the 45° line");
assert.equal(s8.guides[0].axis, "ray");
s8 = snapAlongRay([300, 0], [0, 1], 98, snap); // straight up through the point (300,100)
assert.ok(Math.abs(s8.t - 100) < 1e-6 && s8.guides.some((g) => g.axis === "point"), "through the point");
s8 = snapAlongRay([0, 300], [1, 0], 148, { ...snap, ys: [] }); // level, crossing the diagonal at (150,300)
assert.ok(Math.abs(s8.t - 150) < 1e-6 && s8.guides.some((g) => g.axis === "point" && g.on === "path"), "meets the stroke");
s8 = snapAlongRay([0, 300], [1, 0], 400, { ...snap, ys: [] });
assert.equal(s8.t, 400, "nothing near: stays where dragged");

// 9. a box moved with ⇧ stays on the line, even when it snaps
const b = { minX: 0, maxX: 100, minY: 0, maxY: 40 };
const moved = dragBox(b, "move", 120, 112, { shift: true, fromCenter: false }, { xs: [], ys: [{ at: 160, label: "x-height" }], threshold: 6 });
assert.ok(Math.abs(moved.box.maxY - 160) < 1e-9 && moved.guides.some((g) => g.axis === "y"), "top edge snaps to the guide " + JSON.stringify(moved.box));
assert.ok(Math.abs((moved.box.minX - b.minX) - (moved.box.minY - b.minY)) < 1e-9, "moved at 45°");
const flat = dragBox(b, "move", 150, 4, { shift: true, fromCenter: false }, { xs: [], ys: [{ at: 0 }, { at: 48 }], threshold: 6 });
assert.equal(flat.box.minY, 0, "a level move isn't pulled off its line by a guide above");

console.log("snap check ok");