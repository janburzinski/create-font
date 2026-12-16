// bun scripts/e2e/stage-fit.ts <origin> <directory containing pw/> <screenshot prefix>
import assert from "node:assert/strict";
import { join } from "node:path";
import { customGlyph, newDoc } from "../../src/lib/font/doc";
import { materialize } from "../../src/lib/glyphs/compile";
import { mapPaths } from "../../src/lib/glyphs/transform";

const [origin, dir, prefix] = process.argv.slice(2);
const pw = join(dir, "pw");
const { chromium } = await import(join(pw, "node_modules/playwright-core/index.mjs")) as typeof import("playwright-core");
const browser = await chromium.launch({ executablePath: (await Bun.file(join(pw, "exe.txt")).text()).trim() });
const doc = newDoc("Sample", "template");
doc.metrics.xHeight = 501;
for (const char of ["h", "j"]) {
  const paths = mapPaths(materialize(doc, char), () => true, ([x, y]) => [x * 2.6, y * 2.6], doc.params);
  doc.glyphs[char] = customGlyph(paths, "edit");
}
const errors: string[] = [];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 800 } });
  page.on("pageerror", e => errors.push(e.message));
  await page.addInitScript(font => {
    localStorage.setItem("create:device-font", JSON.stringify(font));
    localStorage.setItem("create:welcomed", "1");
  }, doc);
  await page.goto(origin + "/#/f/device/design");
  const input = page.getByLabel("Sample text");
  const stage = page.locator(".stage");
  const sample = "jsndfgkhbsdfgjhb";
  await input.fill(sample);
  await page.locator(".stage .letter").nth(sample.length - 1).waitFor();
  await page.evaluate(() => document.fonts.ready);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await stage.screenshot({ path: `${prefix}-${colorScheme}.png` });
  }
  for (const text of [sample, "hj", "h".repeat(40)]) {
    await input.fill(text);
    const offsets = await stage.evaluate(el => {
      const guides = el.querySelectorAll(".m-line");
      return [...el.querySelectorAll(".m-label")].map((label, i) =>
        Number(guides[i].getAttribute("y1")) - Number(label.getAttribute("y")));
    });
    assert.ok(offsets.every(offset => offset >= 4.99), "each label stays above its guide");
    const clipped = await stage.evaluate(el => {
      const area = el.getBoundingClientRect();
      const bar = el.querySelector(".stage-bar")!.getBoundingClientRect();
      return [...el.querySelectorAll(".letter .ink")].flatMap((ink, i) => {
        const r = ink.getBoundingClientRect();
        return r.top < bar.bottom || r.bottom > area.bottom || r.left < area.left || r.right > area.right ? [i] : [];
      });
    });
    assert.deepEqual(clipped, [], `clipped letters in ${text}`);
  }
  await input.blur();
  await page.keyboard.press("ControlOrMeta+z");
  await page.waitForFunction(() => document.querySelector<HTMLInputElement>(".stage input")?.value === "hj");
  assert.deepEqual(errors, []);
  console.log("PASS sample bounds, light/dark, undo");
} finally {
  await browser.close();
}