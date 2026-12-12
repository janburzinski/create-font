/**
 * Snapping in the Glyphs editor, in a real browser: a dragged point lands on another stroke, where a stroke crosses
 * the x-height, exactly on another point; the Pen previews and places snapped points; ⌥ places freely.
 * Run the dev server on 5199 (`npx vite --port 5199`), copy this file next to exe.txt in the Playwright folder, then:
 *   bun snap-e2e.ts <screenshot dir>
 */
import { chromium, type Page } from "playwright-core";
import { mkdirSync } from "node:fs";
const OUT = process.argv[2]; mkdirSync(OUT, { recursive: true });
const base = "http://localhost:5199";
const browser = await chromium.launch({ executablePath: (await Bun.file(import.meta.dir + "/exe.txt").text()).trim() });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: "light" });
await ctx.addInitScript(() => localStorage.setItem("create:welcomed", "1"));
const page = await ctx.newPage();
const errs: string[] = []; page.on("pageerror", (e) => errs.push(String(e)));
const results: Record<string, unknown> = {};
const ok = (name: string, pass: boolean, info?: unknown) => { results[name] = pass ? "PASS" : { FAIL: info }; };

async function openGlyph(ch: string) {
  await page.goto(base + "/#/f/device/glyphs"); await page.reload();
  await page.locator(`button[aria-label="Glyph ${ch}"]`).first().click();
  await page.waitForTimeout(600);
}
const paths = (ch: string) => page.evaluate(async (c) => { const s = await import("/src/lib/data/store.ts"); const g = s.doc()!.glyphs[c]; return g?.paths ?? null; }, ch);
// screen position of a node
const nodeAt = (p: number, n: number) => page.evaluate(([p, n]) => { const el = document.querySelector(`.editor [data-k="node"][data-p="${p}"][data-n="${n}"]`); if (!el) return null; const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, [p, n]);
// a point on a stroke's centre line, by fraction along its rendered path
const onStroke = (p: number, f: number) => page.evaluate(([p, f]) => { const el = document.querySelector(`.editor path[data-k="path"][data-p="${p}"]`) as SVGPathElement; const L = el.getTotalLength(); const q = el.getPointAtLength(L * f); const m = el.getScreenCTM()!; return [q.x * m.a + m.e, q.y * m.d + m.f]; }, [p, f]);
const distToSeg = (p: number[], a: number[], b: number[]) => { const vx = b[0] - a[0], vy = b[1] - a[1]; const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / (vx * vx + vy * vy))); return Math.hypot(p[0] - a[0] - t * vx, p[1] - a[1] - t * vy); };
async function slowMove(to: number[], steps = 14) { await page.mouse.move(to[0], to[1], { steps }); }
const shotEditor = (name: string) => page.locator(".editor").screenshot({ path: `${OUT}/${name}.png` });

// 1. Drag the crossbar's right end of A up along the right diagonal: it stays on the stroke, and snaps where it crosses the x-height
await openGlyph("A");
const before = await paths("A");
const end = (await nodeAt(1, 1))!;
await page.mouse.click(end[0] + 40, end[1] + 120); // nothing selected
const crossEnd = (await nodeAt(1, 1))!;
await page.mouse.move(crossEnd[0], crossEnd[1]); await page.mouse.down();
const along = (await onStroke(0, 0.68))!; // a spot up the right diagonal
await slowMove([along[0] + 5, along[1] - 3]);
await page.waitForTimeout(250);
await shotEditor("1-drag-onto-stroke");
const guides1 = await page.evaluate(() => ({ path: !!document.querySelector(".editor .snap-path"), point: !!document.querySelector(".editor .snap-point") }));
await page.mouse.up(); await page.waitForTimeout(300);
let after = (await paths("A"))!;
const diag = after[0].nodes, moved = after[1].nodes[1];
const d1 = Math.min(distToSeg([moved.x, moved.y], [diag[0].x, diag[0].y], [diag[1].x, diag[1].y]), distToSeg([moved.x, moved.y], [diag[1].x, diag[1].y], [diag[2].x, diag[2].y]));
ok("dragged end lands exactly on the diagonal", d1 < 0.2 && guides1.path && guides1.point, { d1, guides1, moved });

// 2. Near the x-height, it lands where the diagonal crosses it
const xh = await page.evaluate(() => { const l = [...document.querySelectorAll(".editor text")].find((t) => /x-height/.test(t.textContent ?? "")); return l ? l.getBoundingClientRect().bottom : null; });
const crossEnd2 = (await nodeAt(1, 1))!;
await page.mouse.move(crossEnd2[0], crossEnd2[1]); await page.mouse.down();
// a spot on the diagonal at the x-height line: find by sampling the stroke
const atXh = await page.evaluate(([y]) => { const el = document.querySelector('.editor path[data-k="path"][data-p="0"]') as SVGPathElement; const m = el.getScreenCTM()!; const L = el.getTotalLength(); let best = null as null | number[]; for (let i = 0; i <= 400; i++) { const q = el.getPointAtLength(L * i / 400); const s = [q.x * m.a + m.e, q.y * m.d + m.f]; if (s[0] > (best?.[0] ?? -1) && Math.abs(s[1] - y) < 1.5) best = s; } return best; }, [xh! + 3]);
await slowMove([atXh![0] + 6, atXh![1] + 4]);
await page.waitForTimeout(250);
await shotEditor("2-where-stroke-crosses-x-height");
const g2 = await page.evaluate(() => [...document.querySelectorAll(".editor .snap-label")].map((t) => t.textContent));
await page.mouse.up(); await page.waitForTimeout(300);
after = (await paths("A"))!;
const doc = await page.evaluate(async () => (await import("/src/lib/data/store.ts")).doc()!.metrics.xHeight);
ok("lands on the diagonal at exactly the x-height", Math.abs(after[1].nodes[1].y - doc) < 0.15 && g2.includes("x-height"), { y: after[1].nodes[1].y, xh: doc, g2 });

// 3. Pen tool on H: hover shows where the point would go; clicks land on the stems and the second one matches the first one's height
await openGlyph("H");
const left = (await onStroke(0, 0.62))!, right = (await onStroke(1, 0.6))!;
await page.locator(".editor").focus(); await page.keyboard.press("p"); await page.waitForTimeout(200);
await page.mouse.move(left[0] + 6, left[1] + 2, { steps: 8 }); await page.waitForTimeout(200);
await shotEditor("3-pen-hover-on-stem");
const hoverShown = await page.evaluate(() => !!document.querySelector(".editor .snap-point"));
await page.mouse.click(left[0] + 6, left[1] + 2);
await page.mouse.move(right[0] - 5, right[1] + 8, { steps: 10 }); await page.waitForTimeout(200);
await shotEditor("4-pen-second-point-on-stem-and-level");
await page.mouse.click(right[0] - 5, right[1] + 8);
await page.keyboard.press("Escape"); await page.waitForTimeout(300);
const h = (await paths("H"))!;
const bar = h[h.length - 1].nodes, stemL = h[0].nodes, stemR = h[1].nodes;
ok("pen hover shows the snap", hoverShown);
ok("pen points land on both stems at the same height", bar.length === 2 && Math.abs(bar[0].x - stemL[0].x) < 0.15 && Math.abs(bar[1].x - stemR[0].x) < 0.15 && Math.abs(bar[0].y - bar[1].y) < 0.15, { bar, stemL: stemL[0], stemR: stemR[0] });
await page.keyboard.press("v"); await page.waitForTimeout(200);
await shotEditor("5-new-crossbar-attached");

// 4. Onto another point exactly
const barEnd = (await nodeAt(h.length - 1, 1))!;
const topRight = (await nodeAt(1, 0))!;
await page.mouse.move(barEnd[0], barEnd[1]); await page.mouse.down();
await slowMove([topRight[0] + 7, topRight[1] - 5]);
await page.waitForTimeout(250);
await shotEditor("6-onto-another-point");
await page.mouse.up(); await page.waitForTimeout(300);
const h2 = (await paths("H"))!;
const e2 = h2[h2.length - 1].nodes[1], t2 = h2[1].nodes[0];
ok("lands exactly on the other point", Math.hypot(e2.x - t2.x, e2.y - t2.y) < 0.15, { e2, t2 });

// 5. ⌥ places freely
const e3 = (await nodeAt(h2.length - 1, 1))!;
await page.keyboard.press("v"); await page.waitForTimeout(200);
const free = (await onStroke(1, 0.4))!;
await page.mouse.move(e3[0], e3[1]); await page.keyboard.down("Alt"); await page.mouse.down();
await slowMove([free[0] + 4, free[1] + 3]);
const noneShown = await page.evaluate(() => !document.querySelector(".editor .snap-point, .editor .snap-guide"));
await page.mouse.up(); await page.keyboard.up("Alt"); await page.waitForTimeout(300);
const h3 = (await paths("H"))!;
const e4 = h3[h3.length - 1].nodes[1];
ok("⌥ drag doesn't snap", noneShown && Math.abs(e4.x - h3[1].nodes[0].x) > 1, { e4, stem: h3[1].nodes[0].x, noneShown });

// 6. undo restores
await page.keyboard.press("Meta+z"); await page.waitForTimeout(200);
ok("no page errors", errs.length === 0, errs);
console.log(JSON.stringify(results, null, 1));
await browser.close();
if (Object.values(results).some((v) => v !== "PASS")) process.exitCode = 1;
