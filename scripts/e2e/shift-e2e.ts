/**
 * ⇧ in the Glyphs editor, in a real browser: a dragged point, the Pen's next point and a dragged-out handle stay at
 * 0°, 45° or 90°, and the locked line is drawn while dragging.
 * Run the dev server on 5199 (`npx vite --port 5199`), copy this file next to exe.txt in the Playwright folder, then:
 *   bun shift-e2e.ts <screenshot dir>
 */
import { chromium } from "playwright-core";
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
const hitAt = (k: string, p: number, n: number) => page.evaluate(([k, p, n]) => { const el = document.querySelector(`.editor [data-k="${k}"][data-p="${p}"][data-n="${n}"]`); if (!el) return null; const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, [k, p, n] as const);
const nodeAt = (p: number, n: number) => hitAt("node", p, n);
const lastPath = () => page.evaluate(() => Math.max(...[...document.querySelectorAll('.editor [data-k="node"]')].map((e) => +e.getAttribute("data-p")!)));
const shot = (name: string) => page.locator(".editor").screenshot({ path: `${OUT}/${name}.png` });
// angle on screen, in degrees, of the line from a to b, and its distance to the nearest multiple of 45°
const angle = (a: number[], b: number[]) => { const deg = (Math.atan2(-(b[1] - a[1]), b[0] - a[0]) * 180) / Math.PI; return { deg: +deg.toFixed(2), off: Math.abs(deg - Math.round(deg / 45) * 45) }; };

// 1. Drag the H crossbar's right end up and to the right at about 40°: it moves at exactly 45°, and the line shows
await openGlyph("H");
await page.mouse.click(60, 860);
const p0 = (await nodeAt(2, 1))!;
await page.mouse.move(p0[0], p0[1]); await page.mouse.down();
await page.keyboard.down("Shift");
await page.mouse.move(p0[0] + 120, p0[1] - 100, { steps: 14 }); await page.waitForTimeout(250);
const ray1 = await page.locator(".editor .snap-ray").count();
await shot("1-drag-at-45");
await page.mouse.up(); await page.keyboard.up("Shift"); await page.waitForTimeout(300);
const p1 = (await nodeAt(2, 1))!;
const a1 = angle(p0, p1);
ok("dragged point moves at exactly 45°", a1.off < 0.6 && Math.abs(a1.deg - 45) < 1 && ray1 === 1, { a1, ray1 });
ok("the locked line goes away on release", (await page.locator(".editor .snap-ray").count()) === 0);

// 2. Nearly level drag: stays exactly level
const q0 = (await nodeAt(2, 0))!;
await page.mouse.move(q0[0], q0[1]); await page.mouse.down(); await page.keyboard.down("Shift");
await page.mouse.move(q0[0] - 90, q0[1] + 14, { steps: 12 }); await page.waitForTimeout(150);
await page.mouse.up(); await page.keyboard.up("Shift"); await page.waitForTimeout(300);
const q1 = (await nodeAt(2, 0))!;
ok("nearly level drag stays level", Math.abs(q1[1] - q0[1]) < 0.6 && q1[0] < q0[0] - 50, { q0, q1 });

// 3. Pen: second point with ⇧ at about 50° from the first lands at 45°
await openGlyph("H");
await page.locator(".editor").focus(); await page.keyboard.press("p"); await page.waitForTimeout(200);
const s0 = [560, 700];
await page.mouse.click(s0[0], s0[1]);
await page.keyboard.down("Shift");
await page.mouse.move(s0[0] + 100, s0[1] - 120, { steps: 10 }); await page.waitForTimeout(200);
const penRay = await page.locator(".editor .snap-ray").count();
await shot("2-pen-at-45");
await page.mouse.click(s0[0] + 100, s0[1] - 120);
await page.keyboard.up("Shift");
await page.keyboard.press("Escape"); await page.keyboard.press("v"); await page.waitForTimeout(300);
const lp = await lastPath();
const n0 = (await nodeAt(lp, 0))!, n1 = (await nodeAt(lp, 1))!;
const a3 = angle(n0, n1);
ok("pen point placed at exactly 45° from the last", a3.off < 0.6 && Math.abs(a3.deg - 45) < 1 && penRay === 1, { a3, penRay });

// 4. Pen drag-out with ⇧: the handle comes out level
await page.keyboard.press("p"); await page.waitForTimeout(200);
const t0 = [900, 600];
await page.mouse.move(t0[0], t0[1]); await page.mouse.down(); await page.keyboard.down("Shift");
await page.mouse.move(t0[0] + 80, t0[1] + 12, { steps: 10 });
const outDuring = await page.locator(".editor .snap-ray").count();
await page.mouse.up();
const outAfter = await page.locator(".editor .snap-ray").count();
await page.keyboard.up("Shift");
ok("pen drag-out line shows while dragging and clears on release", outDuring === 1 && outAfter === 0, { outDuring, outAfter });
await page.keyboard.press("Escape"); await page.keyboard.press("v"); await page.waitForTimeout(300);
const lp2 = await lastPath();
await page.mouse.click((await nodeAt(lp2, 0))![0], (await nodeAt(lp2, 0))![1]); await page.waitForTimeout(200);
const hn = (await nodeAt(lp2, 0))!, ho = await hitAt("ho", lp2, 0);
ok("pen handle dragged out level", !!ho && Math.abs(ho[1] - hn[1]) < 0.6 && ho[0] > hn[0] + 30, { hn, ho });

// 5. Dragging that handle with ⇧ at about 40° keeps it at 45° from its point
await page.mouse.move(ho![0], ho![1]); await page.mouse.down(); await page.keyboard.down("Shift");
await page.mouse.move(hn[0] + 70, hn[1] - 58, { steps: 10 }); await page.waitForTimeout(200);
await shot("3-handle-at-45");
await page.mouse.up(); await page.keyboard.up("Shift"); await page.waitForTimeout(300);
const ho2 = (await hitAt("ho", lp2, 0))!;
const a5 = angle(hn, ho2);
ok("handle dragged at exactly 45°", a5.off < 0.8 && Math.abs(a5.deg - 45) < 1.5, { a5 });

// 5b. a Pen point snapped onto a stem keeps its snap ring while its handle is dragged out, with or without ⇧
await page.keyboard.press("Escape"); await page.keyboard.press("v"); await page.waitForTimeout(200);
const stem = await page.evaluate(() => { const el = document.querySelector('.editor path[data-k="path"][data-p="0"]') as SVGPathElement; const m = el.getScreenCTM()!; const q = el.getPointAtLength(el.getTotalLength() * 0.3); return [q.x * m.a + m.e, q.y * m.d + m.f]; });
await page.keyboard.press("p"); await page.waitForTimeout(200);
await page.mouse.move(stem[0] + 5, stem[1]); await page.mouse.down();
await page.mouse.move(stem[0] + 60, stem[1] - 30, { steps: 8 });
const ringFree = await page.locator(".editor .snap-point").count();
await page.keyboard.down("Shift"); await page.mouse.move(stem[0] + 70, stem[1] - 35, { steps: 4 });
const ringShift = await page.locator(".editor .snap-point").count(), rayShift = await page.locator(".editor .snap-ray").count();
await page.mouse.up(); await page.keyboard.up("Shift"); await page.keyboard.press("Escape"); await page.keyboard.press("v"); await page.waitForTimeout(200);
ok("pen drag-out keeps the anchor's snap shown", ringFree === 1 && ringShift === 1 && rayShift === 1, { ringFree, ringShift, rayShift });

// 6. Two points selected and moved together with ⇧ at about 50°: both move by the same 45° step
await openGlyph("H");
await page.mouse.click(60, 860);
const m0 = (await nodeAt(0, 0))!, m1 = (await nodeAt(0, 1))!;
await page.mouse.click(m0[0], m0[1]);
await page.keyboard.down("Shift"); await page.mouse.click(m1[0], m1[1]); await page.keyboard.up("Shift");
await page.mouse.move(m0[0], m0[1]); await page.mouse.down(); await page.keyboard.down("Shift");
await page.mouse.move(m0[0] - 80, m0[1] - 96, { steps: 12 }); await page.waitForTimeout(150);
await page.mouse.up(); await page.keyboard.up("Shift"); await page.waitForTimeout(300);
const m0b = (await nodeAt(0, 0))!, m1b = (await nodeAt(0, 1))!;
const a6 = angle(m0, m0b);
ok("selection moves together at 45°", a6.off < 0.6 && Math.abs(a6.deg - 135) < 1 && Math.abs((m1b[0] - m1[0]) - (m0b[0] - m0[0])) < 0.6 && Math.abs((m1b[1] - m1[1]) - (m0b[1] - m0[1])) < 0.6, { a6, m0, m0b, m1, m1b });

ok("no page errors", errs.length === 0, errs);
console.log(JSON.stringify(results, null, 1));
await browser.close();
if (Object.values(results).some((v) => v !== "PASS")) process.exitCode = 1;
