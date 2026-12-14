import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const [mode, toolsDir] = process.argv.slice(2);
if ((mode !== "record" && mode !== "compare") || !toolsDir) {
  throw new Error("Usage: bun scripts/e2e/editor-e2e.ts record|compare <OpenCode temp directory>");
}
const pw = join(toolsDir, "pw");
const { chromium } = await import(join(pw, "node_modules/playwright-core/index.mjs")) as typeof import("playwright-core");
const exe = (await Bun.file(join(pw, "exe.txt")).text()).trim();
const harness = await Bun.file(join(toolsDir, "e2e-harness.js")).text();
const images = join(toolsDir, "editor-golden", mode);
await mkdir(images, { recursive: true });

const browser = await chromium.launch({ executablePath: exe, headless: true });
let fixtureId = "";
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: "dark", reducedMotion: "reduce" });
// the test account may have fonts an agent changed while create was closed; their notice isn't what's tested here
await page.addInitScript(() => localStorage.setItem("create:agent-changes-seen", JSON.stringify({ "*": 8.64e15 })));
try {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const $ = (selector: string) => page.locator(selector).first();
  const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
  const check = (name: string, pass: boolean) => {
    if (!pass) throw new Error(name);
    console.log("PASS " + name);
  };
  const editor = (script: string) => page.evaluate(`(async () => {
    ${harness}
    const frame = () => new Promise(requestAnimationFrame);
    const center = el => {
      const r = el.getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2];
    };
    const drag = (target, surface, from, to, options = {}) => {
      fire(target, "pointerdown", ...from, options);
      fire(surface, "pointermove", ...to, options);
    };
    const cut = (target, point, options = {}) => fire(target, "pointerup", ...point, options);
    ${script}
    return R;
  })()`) as Promise<string[]>;
  const run = async (script: string) => {
    for (const result of await editor(script)) {
      if (result.startsWith("FAIL ")) throw new Error(result);
      console.log(result);
    }
  };
  const screenshot = async (name: string) => {
    await page.mouse.move(10, 10);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    });
    const output = await page.screenshot({ path: join(images, name + ".png"), animations: "disabled" });
    if (mode === "compare") {
      const before = await readFile(join(toolsDir, "editor-golden", "record", name + ".png"));
      if (before.equals(output)) {
        console.log("PASS " + name + " screenshot byte-identical");
        return;
      }
      // compared on a blank page: the app's Content-Security-Policy rightly blocks fetching data: URLs
      const scratch = await page.context().browser()!.newPage();
      const result = await scratch.evaluate(async (images) => {
        const [a, b] = await Promise.all(images.map(async (url) => {
          const image = await createImageBitmap(await (await fetch(url)).blob());
          const canvas = new OffscreenCanvas(image.width, image.height);
          const context = canvas.getContext("2d")!;
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height);
        }));
        if (a.width !== b.width || a.height !== b.height) throw new Error("Screenshot dimensions changed");
        let pixels = 0, maxDelta = 0;
        for (let i = 0; i < a.data.length; i += 4) {
          const delta = Math.max(...[0, 1, 2, 3].map((c) => Math.abs(a.data[i + c] - b.data[i + c])));
          if (delta) pixels++;
          maxDelta = Math.max(maxDelta, delta);
        }
        return { pixels, maxDelta };
      }, [before, output].map((png) => "data:image/png;base64," + png.toString("base64")));
      await scratch.close();
      // Chromium can round a few dozen antialiased edge pixels differently on a fresh server; a real
      // change moves far more pixels or by far more than 6 of 255.
      check(`${name} screenshot (${result.pixels} pixels differ, max channel delta ${result.maxDelta})`,
        result.pixels <= 24 && result.maxDelta <= 6);
    }
  };
  const section = async (name: string, selector: string) => {
    await page.locator(`.dock .section[aria-label="${name}"]`).click();
    await $(selector).waitFor();
  };
  const liveFont = async (selector: string, previous = "") => {
    await page.waitForFunction(({ selector, previous }) => {
      const current = getComputedStyle(document.querySelector(selector)!).fontFamily;
      const family = current.match(/create-live-\d+/)?.[0];
      return !!family && family !== previous;
    }, { selector, previous });
    await page.evaluate(async () => { await document.fonts.ready; });
  };

  await page.goto("http://localhost:5203/#/sign-in");
  await $(".auth, .library").waitFor();
  if (await $(".auth").count()) {
    if (process.env.EDITOR_SIGN_UP) await button("Create account").click();
    await $("input[name=email]").fill("jan@bejanic.de");
    await $("input[name=password]").fill("localtestpassword");
    await $(".auth-submit").click();
    await $(".library, .auth-error").waitFor();
    if (await $(".auth-error").count()) throw new Error(await $(".auth-error").innerText());
  }
  await button("New font").click();
  await page.getByRole("textbox", { name: "Font name" }).fill("Editor Golden");
  await button("Create font").click();
  await page.waitForURL(/#\/f\/[^/]+\//);
  fixtureId = new URL(page.url()).hash.split("/")[2];
  await $(".stage .letter").waitFor();
  await screenshot("editor-design");

  await run(`
    const stage = $(".stage");
    setVal($('input[aria-label="Sample text"]'), "H");
    await frame();
    const letter = $(".stage .letter");
    const start = center(letter);
    const width = () => Number($(".stage .adv-label").textContent);
    const oldAdvance = width();
    const right = [start[0] + 35, start[1]];
    drag(letter, stage, start, right, { shiftKey: true });
    await frame();
    const uneven = $(".stage .xf-size").textContent;
    ok("Stage sideways drag changes bearings without changing advance", uneven.includes("←") && width() === oldAdvance, uneven);
    cut(stage, right);
    const next = center(letter);
    const back = [next[0] - 35, next[1]];
    drag(letter, stage, next, back, { shiftKey: true });
    await frame();
    ok("Stage snaps to even spacing", $$(".stage .snap-label").some(el => el.textContent === "even spacing"));
    cut(stage, back);

    const ink = () => $(".stage .letter .ink").getAttribute("d");
    const beforeVertical = ink();
    const box = $(".stage .xf-box").getBoundingClientRect();
    const guide = $(".stage .m-hit").getBoundingClientRect();
    const from = center(letter);
    const to = [from[0], from[1] + guide.top - box.top];
    drag(letter, stage, from, to);
    await frame();
    ok("Stage vertical drag moves outline and snaps to ascender", ink() !== beforeVertical && $$(".stage .snap-label").some(el => el.textContent === "ascender"));
    cut(stage, to);

    const corner = $(".stage .xf-hit");
    const fromCorner = center(corner);
    const beforeResize = ink();
    const toCorner = [fromCorner[0] - 28, fromCorner[1] - 28];
    drag(corner, stage, fromCorner, toCorner);
    cut(stage, toCorner);
    ok("Stage corner resize flushes a queued move on release", ink() !== beforeResize);

    const point = $(".stage .node");
    const fromPoint = center(point);
    const beforePoint = ink();
    const toPoint = [fromPoint[0] + 14, fromPoint[1] + 13];
    drag(point, stage, fromPoint, toPoint);
    cut(stage, toPoint);
    ok("Stage point drag reshapes ink", ink() !== beforePoint);

    const metric = $(".stage .m-hit");
    const beforeMetric = $(".stage .m-label").textContent;
    const fromMetric = center(metric);
    const toMetric = [fromMetric[0], fromMetric[1] + 24];
    drag(metric, stage, fromMetric, toMetric);
    cut(stage, toMetric);
    ok("Stage metric drag changes metric value", $(".stage .m-label").textContent !== beforeMetric);
    letter.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  `);
  await $(".glyphs .editor").waitFor();
  check("Stage double click opens the letter in Glyphs", (await $(".insp-big").innerText()) === "H");
  await run(`
    const surface = $(".editor");
    const paths = $$('[data-k="path"]', surface);
    const clickStroke = (path, shiftKey = false) => {
      const p = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM());
      fire(path, "pointerdown", p.x, p.y, { shiftKey });
      cut(surface, [p.x, p.y]);
    };
    const selected = () => $$(".editor .node.sel").length;
    clickStroke(paths[0]);
    ok("Glyphs click selects the whole stroke", selected() === $$('[data-k="node"][data-p="0"]', surface).length);
  `);
  await screenshot("editor-glyphs");
  await run(`
    const surface = $(".editor");
    const svg = $("svg", surface);
    const paths = $$('[data-k="path"]', surface);
    const point = paths[1].getPointAtLength(paths[1].getTotalLength() / 2).matrixTransform(paths[1].getScreenCTM());
    const selected = () => $$(".editor .node.sel").length;
    const first = selected();
    fire(paths[1], "pointerdown", point.x, point.y, { shiftKey: true });
    cut(surface, [point.x, point.y]);
    ok("Glyphs shift-click adds a stroke", selected() > first);

    key("Escape");
    const r = surface.getBoundingClientRect();
    const nodes = $$('[data-k="node"]', surface).map(center);
    const from = [Math.min(r.left, ...nodes.map(([x]) => x)) - 25, Math.min(r.top, ...nodes.map(([, y]) => y)) - 25];
    const to = [Math.max(r.right, ...nodes.map(([x]) => x)) + 25, Math.max(r.bottom, ...nodes.map(([, y]) => y)) + 25];
    drag(svg, surface, from, to);
    ok("Glyphs renders marquee while dragging", !!$(".marquee", surface));
    cut(surface, to);
    ok("Glyphs marquee selects all visible nodes", selected() === $$('[data-k="node"]', surface).length);

    key("Escape");
    const ink = () => $(".editor .ink").getAttribute("d");
    const beforeMove = ink();
    const mid = center($(".editor .ink"));
    const end = [mid[0] + 35, mid[1]];
    drag(svg, surface, mid, end, { metaKey: true });
    cut(surface, end);
    key("Meta");
    ok("Glyphs command-drag moves the whole glyph", ink() !== beforeMove);

    btn("Resize", $(".glyphs .editor-toolbar")).click();
    const grip = $(".editor .xf-hit[data-h=nw]");
    const at = center(grip);
    const lineY = Number($$(".editor .m-line")[1].getAttribute("y1")) + r.top;
    const nearLine = [at[0], lineY + 2];
    const beforeBox = ink();
    drag(grip, surface, at, nearLine, { shiftKey: true });
    await frame();
    ok("Glyphs resize box snaps to metrics", $$(".editor .snap-label").some(el => el.textContent === "cap height"));
    cut(surface, nearLine);
    ok("Glyphs corner resize reshapes ink", ink() !== beforeBox);
    btn("Resize", $(".glyphs .editor-toolbar")).click();

    const [cx, cy] = center(surface);
    const raw = () => $(".editor g[transform]").getAttribute("transform");
    const beforePinch = raw();
    fire(svg, "pointerdown", cx - 40, cy, { pointerType: "touch", pointerId: 31 });
    fire(svg, "pointerdown", cx + 40, cy, { pointerType: "touch", pointerId: 32 });
    fire(surface, "pointermove", cx + 85, cy, { pointerType: "touch", pointerId: 32 });
    cut(surface, [cx - 40, cy], { pointerType: "touch", pointerId: 31 });
    cut(surface, [cx + 85, cy], { pointerType: "touch", pointerId: 32 });
    ok("Glyphs pinch changes the view", raw() !== beforePinch);

    const count = () => $$('[data-k="node"]', surface).length;
    const n0 = count();
    key("p");
    drag(svg, surface, [cx - 70, cy + 40], [cx - 48, cy + 51]);
    cut(surface, [cx - 48, cy + 51]);
    ok("Glyphs Pen adds a node and handles", count() === n0 + 1 && !!$('[data-k="ho"][data-p="3"]', surface));
    key("Enter");

    key("d");
    fire(svg, "pointerdown", cx - 65, cy + 90);
    for (let i = 1; i < 10; i++) fire(surface, "pointermove", cx - 65 + i * 6, cy + 90 - i * 3);
    cut(surface, [cx - 11, cy + 63]);
    const drawn = count();
    ok("Glyphs Draw adds fitted nodes", drawn > n0 + 1);
    key("e");
    fire(svg, "pointerdown", cx - 65, cy + 90);
    cut(surface, [cx - 65, cy + 90]);
    ok("Glyphs Erase removes a whole stroke", count() < drawn);
    key("v");
  `);

  await section("Write", ".write .editor");
  await screenshot("editor-write");
  // Let the prior glyph edits finish their debounced font build before writing.
  await page.waitForTimeout(600);
  await page.evaluate(async () => { await document.fonts.ready; });
  const priorFamily = await page.evaluate(() => {
    const face = [...document.fonts].find((font) => font.family.startsWith("create-live-"));
    return face?.family || "";
  });
  await run(`
    const surface = $(".write .editor");
    const svg = $("svg", surface);
    const [x, y] = center(surface);
    const ink = () => $(".ink", surface).getAttribute("d");
    const before = ink();
    const pen = { pointerType: "pen", pointerId: 51, pressure: 0.6 };
    const palm = { pointerType: "touch", pointerId: 52 };
    fire(svg, "pointerdown", x, y, pen);
    fire(svg, "pointerdown", x - 80, y + 50, palm);
    fire(surface, "pointermove", x - 35, y + 50, palm);
    cut(surface, [x - 35, y + 50], palm);
    for (let i = 1; i < 10; i++) fire(surface, "pointermove", x + i * 7, y - i * 5, pen);
    cut(surface, [x + 63, y - 45], pen);
    ok("Write keeps a Pencil stroke while rejecting a palm", ink() !== before && btn("Pencil only").getAttribute("aria-pressed") === "true");
    const written = ink();
    const transform = () => $(".editor g[transform]").getAttribute("transform");
    const oldView = transform();
    drag(svg, surface, [x - 30, y], [x + 20, y], palm);
    cut(surface, [x + 20, y], palm);
    ok("Write Pencil-only touch pans without drawing", written === ink() && oldView !== transform());
  `);

  await section("Test", ".tester");
  await liveFont(".tester", priorFamily);
  await screenshot("editor-test");
  const download = page.waitForEvent("download");
  await button("Download .otf").click();
  check("Test downloads an OpenType font", (await download).suggestedFilename() === "EditorGolden-Regular.otf");

  await button("Preview").click();
  const dialog = page.locator("dialog.preview-sheet[open]");
  await dialog.waitFor();
  for (const theme of ["Paper", "Dark", "Blue"]) {
    await dialog.getByRole("button", { name: theme, exact: true }).click();
    check("Preview background: " + theme, await dialog.getAttribute("data-theme") === theme.toLowerCase());
  }
  await liveFont("dialog .preview-text");
  await screenshot("editor-preview");
  await button("Open on the right").click();
  const dock = page.locator(".preview-dock");
  await dock.waitFor();
  check("Docked preview remembers Blue", await dock.getAttribute("data-theme") === "blue");
  await dialog.waitFor({ state: "detached" });
  await run(`
    const dock = $(".preview-dock");
    const grip = $(".dock-handle", dock);
    const oldWidth = dock.getBoundingClientRect().width;
    const at = center(grip);
    const to = [at[0] - 55, at[1]];
    drag(grip, grip, at, to);
    const resizing = dock.classList.contains("resizing");
    cut(grip, to);
    const width = await until(() => {
      const current = dock.getBoundingClientRect().width;
      return current > oldWidth + 45 ? current : null;
    });
    ok("Docked preview resizes by pointer", resizing && width !== null, { oldWidth, width, style: dock.style.width });
  `);
  await screenshot("editor-preview-docked");
  await button("Open full screen").click();
  await dialog.waitFor();
  await dialog.getByRole("button", { name: "Close preview" }).click();
  await dock.getByRole("button", { name: "Close preview" }).click();
  await dock.waitFor({ state: "detached" });
  check("No browser errors", errors.length === 0);
} finally {
  // the font made for this run goes again, so local accounts don't fill up with fixtures
  if (fixtureId) await page.request.delete(`http://localhost:5203/api/fonts/${fixtureId}`).catch(() => {});
  await browser.close();
}
