/**
 * Start Vite on port 5202. Copy this script to the Playwright install directory
 * alongside exe.txt, then run: bun shell-e2e.ts before
 * Use "after" for the second run. Screenshots are saved beside the script.
 */
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, type Locator, type Response } from "playwright-core";

const phase = process.argv[2] ?? "after";
assert.match(phase, /^(before|after)$/);
const origin = "http://localhost:5202";
const images = `${import.meta.dir}/shell-${phase}`;
await mkdir(images, { recursive: true });

const browser = await chromium.launch({
  executablePath: (await Bun.file(`${import.meta.dir}/exe.txt`).text()).trim(),
});
const context = await browser.newContext({ baseURL: origin, viewport: { width: 1440, height: 900 }, colorScheme: "dark", hasTouch: true });
const page = await context.newPage();
page.setDefaultTimeout(15_000);
const errors: Error[] = [];
page.on("pageerror", (error) => errors.push(error));
// Relative timestamps should not change the visual snapshots. Only on create's pages: Turnstile's frame needs a real clock.
await page.addInitScript((app) => { if (location.origin === app) Date.now = () => 1_000_000_000_000; }, origin);

const name = "Shell E2E Fixture";
const fixtureIds = new Set<string>();
const library = page.locator(".library");
const design = page.locator(".design");
const field = page.getByRole("textbox", { name: "Font name" });
const settings = page.getByRole("button", { name: /^Account and settings/ });
const settingsMenu = page.getByRole("menu", { name: "Account and settings" });
const history = page.locator(".drawer");
const preview = page.getByRole("button", { name: "Preview", exact: true });
const previewMenu = page.getByRole("menu", { name: "Preview" });
const previewDialog = page.locator("dialog.preview-sheet");
const dockedPreview = page.locator(".preview-dock");
const dock = page.getByRole("navigation", { name: "Sections" });
const card = (title: string) => library.getByRole("link").filter({ has: page.getByText(title, { exact: true }) });
const mark = (what: string) => console.log(`PASS ${what}`);

async function signOutFromMenu() {
  await settings.click();
  await settingsMenu.getByRole("menuitem", { name: "Sign out" }).click();
}

async function appearanceIs(theme: "System" | "Dark" | "Light") {
  await settings.click();
  const choice = settingsMenu.getByRole("menuitemradio", { name: theme });
  await choice.click();
  await settingsMenu.waitFor({ state: "hidden" });
  await settings.click();
  assert.equal(await settingsMenu.getByRole("menuitemradio", { name: theme }).getAttribute("aria-checked"), "true");
  await page.keyboard.press("Escape");
  await settingsMenu.waitFor({ state: "hidden" });
  assert.equal(await page.locator("html").getAttribute("data-theme"), theme === "Light" ? "light" : "dark");
}

async function shot(surface: string, theme: "dark" | "light") {
  await page.locator(".toast").first().waitFor({ state: "hidden" });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${images}/${surface}-${theme}.png`, animations: "disabled" });
}

async function rename(title: string) {
  await field.fill(title);
  await field.press("Enter");
}

async function waitForValue(field: Locator, value: string) {
  await page.waitForFunction((wanted) => document.querySelector<HTMLInputElement>(".name-input")?.value === wanted, value);
  assert.equal(await field.inputValue(), value);
}

function fontResponse(response: Response, method: string, id: string, status = 200) {
  return response.url() === `${origin}/api/fonts/${id}` && response.request().method() === method && response.status() === status;
}

try {
  // Visitors land in the editor; the account form has its own page.
  await page.goto(`${origin}/#/sign-in`);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Email").fill("jan@bejanic.de");
  await page.locator("input[name=password]").fill("localtestpassword");
  // Turnstile's test key passes on its own; sign-up waits for its token
  await page.waitForFunction(() => !!document.querySelector<HTMLInputElement>(".auth-challenge input[name=cf-turnstile-response]")?.value, undefined, { timeout: 20000 });
  const signUp = page.waitForResponse((response) => response.url().endsWith("/api/auth/sign-up/email"));
  await page.locator(".auth-submit").click();
  const registration = await signUp;
  if (registration.ok()) {
    await library.waitFor();
    await signOutFromMenu();
    await page.goto(`${origin}/#/sign-in`);
  } else {
    assert.match((await registration.json()).code, /^USER_ALREADY_EXISTS/);
    await page.getByRole("group", { name: "Account" }).getByRole("button", { name: "Sign in" }).click();
  }
  await page.getByLabel("Email").fill("jan@bejanic.de");
  await page.locator("input[name=password]").fill("localtestpassword");
  await page.locator(".auth-submit").click();
  await library.waitFor();
  mark("sign-up form and sign-in");

  const sound = settingsMenu.getByRole("menuitemcheckbox", { name: "Interface sounds" });
  await settings.click();
  assert.equal(await sound.getAttribute("aria-checked"), "true");
  await sound.click();
  assert.equal(await page.evaluate(() => localStorage.getItem("create:sounds")), "off");
  await settings.click();
  assert.equal(await sound.getAttribute("aria-checked"), "false");
  await sound.click();
  await settings.click();
  assert.equal(await sound.getAttribute("aria-checked"), "true");
  await page.keyboard.press("Escape");
  // the menu hands focus back to its button
  assert.equal(await settings.evaluate((el) => document.activeElement === el), true);
  await appearanceIs("Light");
  await appearanceIs("Dark");
  await appearanceIs("System");
  await settings.click();
  assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Agents");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Light");
  await page.keyboard.press("End");
  assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Sign out");
  await page.keyboard.press("Escape");
  assert.equal(await settings.evaluate((el) => document.activeElement === el), true);
  mark("theme choices, menu keyboard behavior and sound toggle");

  await page.getByRole("button", { name: "New font", exact: true }).click();
  await field.fill(name);
  const created = page.waitForResponse((response) => response.url().endsWith("/api/fonts") && response.status() === 201);
  await page.getByRole("button", { name: "Create font" }).click();
  const { id } = await (await created).json();
  fixtureIds.add(id);
  await design.waitFor();
  const designUrl = page.url();
  await page.getByRole("link", { name: "create, all fonts" }).click();
  await card(name).waitFor();
  assert.equal(await dock.count(), 0);
  for (const theme of ["dark", "light"] as const) {
    await appearanceIs(theme === "dark" ? "Dark" : "Light");
    await shot("library", theme);
  }
  await appearanceIs("Dark");
  const prefetch = page.waitForResponse((response) => fontResponse(response, "GET", id));
  await card(name).hover();
  await prefetch;
  const duplicated = page.waitForResponse((response) => response.url().endsWith("/api/fonts") && response.status() === 201);
  await page.getByRole("button", { name: `Duplicate ${name}` }).click();
  const copy = card(`${name} copy`);
  await copy.waitFor();
  fixtureIds.add((await (await duplicated).json()).id);
  const trash = copy.getByRole("button", { name: `Delete ${name} copy` });
  await trash.click();
  await page.keyboard.press("Escape");
  assert.equal(await trash.evaluate((el) => document.activeElement === el), true);
  await trash.click();
  await page.getByRole("dialog", { name: `Delete “${name} copy”?` }).getByRole("button", { name: "Delete", exact: true }).click();
  await copy.waitFor({ state: "detached" });

  await card(name).click();
  await design.waitFor();
  assert.equal(page.url(), designUrl);
  assert.equal(await design.evaluate((el) => getComputedStyle(el).animationName), "view-in");
  mark("library create, duplicate, delete, hover prefetch and editor fade");

  // Wait for idle preloading before traversing the sections, then ensure the
  // transition never replaces the existing section with a spinner.
  await page.waitForFunction(() => performance.getEntriesByType("resource").some((entry) => entry.name.includes("TestView")));
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      if (document.querySelector(".workspace .spinner")) document.documentElement.dataset.shellSpinner = "yes";
    });
    observer.observe(document.querySelector(".workspace")!, { subtree: true, childList: true });
  });
  const firstSection = dock.getByRole("link", { name: "Design" });
  await settings.focus();
  await page.keyboard.press("Tab");
  assert.equal(await firstSection.evaluate((el) => document.activeElement === el), true);
  assert.notEqual(await firstSection.evaluate((el) => getComputedStyle(el).outlineStyle), "none");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".glyphs");
  for (const [section, view] of [["Write", ".write"], ["Test", ".test"], ["Design", ".design"]] as const) {
    await dock.getByRole("link", { name: section }).click();
    await page.waitForSelector(view);
    await page.waitForFunction(() => {
      const current = document.querySelector('.dock [aria-current="page"]')!.getBoundingClientRect();
      const pill = document.querySelector(".dock-pill")!.getBoundingClientRect();
      return Math.abs(current.x - pill.x) < 1 && Math.abs(current.width - pill.width) < 1;
    });
  }
  assert.equal(await page.locator("html").getAttribute("data-shell-spinner"), null);
  assert.equal(await page.locator(".dock-pill").evaluate((el) => getComputedStyle(el).transitionDuration.split(",")[0]), "0.22s");
  assert.equal(await page.locator(".dock-pill").getAttribute("aria-hidden"), "true");
  mark("idle preload, section transitions, keyboard order, focus ring and sliding highlight");

  await rename("Keyboard edit");
  await page.keyboard.press("Meta+z");
  await waitForValue(field, name);
  await page.keyboard.press("Meta+Shift+z");
  await waitForValue(field, "Keyboard edit");
  await page.keyboard.press("Meta+z");
  await page.keyboard.press("Meta+y");
  await waitForValue(field, "Keyboard edit");
  await field.fill("Discard this");
  await field.press("Escape");
  await waitForValue(field, "Keyboard edit");
  await rename(name);
  const manual = page.waitForResponse((response) => fontResponse(response, "PUT", id));
  await field.focus();
  await page.keyboard.press("Meta+s");
  await manual;
  await field.blur();
  await page.getByText("Saved", { exact: true }).waitFor();
  mark("name field, undo, both redo shortcuts and explicit save from the name field");

  await page.getByRole("button", { name: "History" }).click();
  await history.getByRole("button", { name: "Save version" }).click();
  const newName = history.getByRole("textbox", { name: "Version name" });
  await newName.waitFor();
  await newName.fill("Shell checkpoint");
  await newName.press("Enter");
  const checkpoint = history.getByText("Shell checkpoint", { exact: true });
  await checkpoint.waitFor();
  await history.getByRole("button", { name: "Close history" }).click();

  for (const theme of ["dark", "light"] as const) {
    await appearanceIs(theme === "dark" ? "Dark" : "Light");
    await shot("design", theme);
    await page.getByRole("button", { name: /^History/ }).click();
    await checkpoint.waitFor();
    await shot("history", theme);
    await history.getByRole("button", { name: "Close history" }).click();
    await preview.click({ button: "right" });
    await previewMenu.waitFor();
    await shot("preview-menu", theme);
    await page.keyboard.press("Escape");
  }

  await preview.click();
  await previewDialog.waitFor();
  await page.keyboard.press("Escape");
  await previewDialog.waitFor({ state: "hidden" });
  await preview.click({ button: "right" });
  await previewMenu.getByRole("menuitem", { name: "Open on the right" }).click();
  await dockedPreview.waitFor();
  await page.setViewportSize({ width: 800, height: 900 });
  await dockedPreview.waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await dockedPreview.waitFor();
  await preview.click({ button: "right" });
  await previewMenu.getByRole("menuitem", { name: "Close side panel" }).click();
  await dockedPreview.waitFor({ state: "hidden" });

  const touch = await context.newCDPSession(page);
  const box = (await preview.boundingBox())!;
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await previewMenu.waitFor();
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  assert.equal(await previewDialog.isVisible(), false);
  await previewMenu.getByRole("menuitem", { name: "Open full screen" }).click();
  await previewDialog.waitFor();
  await page.keyboard.press("Escape");
  await previewDialog.waitFor({ state: "hidden" });
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export .otf" }).click();
  assert.match((await downloading).suggestedFilename(), /\.otf$/);
  mark("fullscreen and docked preview, right-click, touch hold, viewport and export");

  const autosave = page.waitForResponse((response) => fontResponse(response, "PUT", id));
  await rename("Autosaved name");
  await autosave;
  const fontPath = `/api/fonts/${id}`;
  const serverName = async () => (await (await page.request.get(fontPath)).json()).doc.name;
  assert.equal(await serverName(), "Autosaved name");
  await page.getByRole("button", { name: /^History/ }).click();
  await checkpoint.dblclick();
  const versionName = history.locator(".ver input");
  await versionName.fill("Renamed checkpoint");
  await versionName.press("Enter");
  const version = history.locator(".ver").filter({ has: page.getByText("Renamed checkpoint", { exact: true }) });
  await version.getByRole("button", { name: "Restore" }).click();
  await waitForValue(field, name);
  await version.getByRole("button", { name: "Delete version Renamed checkpoint" }).click();
  await page.getByRole("dialog", { name: "Delete “Renamed checkpoint”?" }).getByRole("button", { name: "Delete", exact: true }).click();
  await version.waitFor({ state: "detached" });
  await history.getByRole("button", { name: "Close history" }).click();
  const flushRestore = page.waitForResponse((response) => fontResponse(response, "PUT", id));
  await page.keyboard.press("Meta+s");
  await flushRestore;
  mark("autosave and History save, rename, restore and delete");

  const fontUrl = `${origin}${fontPath}`;
  await page.route(fontUrl, (route) => route.request().method() === "PUT" ? route.abort("internetdisconnected") : route.continue());
  await rename("Recovered draft");
  await page.getByText("Offline · changes stay on this device").waitFor();
  await page.waitForFunction((id) => Object.keys(localStorage).some((key) => key.startsWith("create:draft:") && key.endsWith(`:${id}`) && localStorage[key].includes("Recovered draft")), id);
  await page.unroute(fontUrl);
  const recovery = page.waitForResponse((response) => fontResponse(response, "PUT", id));
  await page.reload();
  await waitForValue(field, "Recovered draft");
  await recovery;
  assert.equal(await serverName(), "Recovered draft");
  mark("offline draft recovery and replay");

  const editElsewhere = async (title: string) => {
    const saved = await (await page.request.get(fontPath)).json();
    const response = await page.request.put(fontPath, {
      data: { name: title, doc: { ...saved.doc, name: title }, glyphCount: saved.glyphCount, preview: saved.preview, baseUpdatedAt: saved.updatedAt },
    });
    assert.equal(response.status(), 200);
  };
  await editElsewhere("Other device one");
  await rename("Losing local edit");
  await page.getByRole("button", { name: "Load latest" }).click();
  await waitForValue(field, "Other device one");
  await editElsewhere("Other device two");
  await rename("Winning local edit");
  const kept = page.waitForResponse((response) => fontResponse(response, "PUT", id));
  await page.getByRole("button", { name: "Keep mine" }).click();
  await page.getByRole("button", { name: "Keep mine" }).waitFor({ state: "hidden" });
  await kept;
  assert.equal(await serverName(), "Winning local edit");
  await page.getByRole("button", { name: /^History/ }).click();
  await history.getByText("From another device").waitFor();
  await history.getByRole("button", { name: "Close history" }).click();
  mark("real 409 conflicts: Load latest, Keep mine, and checkpoint of the other copy");

  const reload = page.waitForEvent("framenavigated", { predicate: (frame) => frame === page.mainFrame() });
  await page.evaluate(() => {
    sessionStorage.removeItem("create:reloaded-for-update");
    window.dispatchEvent(new Event("vite:preloadError", { cancelable: true }));
  });
  await reload;
  await waitForValue(field, "Winning local edit");
  const suppressed = await page.evaluate(() => {
    const event = new Event("vite:preloadError", { cancelable: true });
    window.dispatchEvent(event);
    return !event.defaultPrevented && !!sessionStorage.getItem("create:reloaded-for-update");
  });
  assert.equal(suppressed, true);
  mark("stale-chunk event reloads once without looping");

  // These regressions are fixed by the review; the baseline only exercises the existing flows.
  if (phase === "after") {
    const firstWrite = Promise.withResolvers<void>();
    let writes = 0;
    await page.route(fontUrl, async (route) => {
      if (route.request().method() === "PUT" && ++writes === 1) await firstWrite.promise;
      await route.continue();
    });

    try {
      const leadingRequest = page.waitForRequest((request) => request.url() === fontUrl && request.method() === "PUT");
      await rename("First in-flight edit");
      await page.keyboard.press("Meta+s");
      await leadingRequest;

      const latestResponse = page.waitForResponse((response) =>
        fontResponse(response, "PUT", id) && response.request().postDataJSON().name === "Latest in-flight edit");
      await rename("Latest in-flight edit");
      await page.keyboard.press("Meta+s");
      assert.equal(await page.getByText("Saved on this device, syncing when online", { exact: true }).count(), 0);
      firstWrite.resolve();
      const lastSave = await latestResponse;
      assert.equal(writes, 2);
      assert.equal(await serverName(), "Latest in-flight edit");
      assert.equal((await lastSave.json()).ok, true);
    } finally {
      firstWrite.resolve();
      await page.unroute(fontUrl);
    }
    mark("overlapping saves join and drain the latest edit against the new revision");

    const versionsPath = `/api/fonts/${id}/versions`;
    const before = await (await page.request.get(versionsPath)).json();
    const archived = before.find((item: { label: string }) => item.label === "From another device");
    assert.ok(archived);
    const versionUrl = `${origin}/api/versions/${archived.id}`;
    const delayedRead = Promise.withResolvers<void>();
    await page.route(versionUrl, async (route) => {
      await delayedRead.promise;
      await route.continue();
    });
    try {
      await page.getByRole("button", { name: /^History/ }).click();
      const checkpoint = history.locator(".ver").filter({ has: page.getByText("From another device", { exact: true }) });
      const readStarted = page.waitForRequest(versionUrl);
      const readFinished = page.waitForResponse(versionUrl);
      await checkpoint.getByRole("button", { name: "Restore" }).click();
      await readStarted;
      await page.getByRole("button", { name: "Close history" }).click();
      await page.getByRole("link", { name: "create, all fonts" }).click();
      await card("Latest in-flight edit").click();
      await waitForValue(field, "Latest in-flight edit");
      delayedRead.resolve();
      await (await readFinished).finished();
      // Let the client process the completed fetch before checking both stores.
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await waitForValue(field, "Latest in-flight edit");
      const after = await (await page.request.get(versionsPath)).json();
      assert.equal(after.length, before.length);
    } finally {
      delayedRead.resolve();
      await page.unroute(versionUrl);
    }
    mark("a delayed restore cannot change a newly reopened instance of the same font");
  }

  await page.getByRole("link", { name: "create, all fonts" }).click();
  await library.waitFor();
  for (const id of fixtureIds) await page.request.delete(`/api/fonts/${id}`);
  fixtureIds.clear();
  await signOutFromMenu();
  // Signed out, the app goes straight back to the editor with the font kept in this browser.
  await page.locator(".stage .letter").first().waitFor();
  assert.match(page.url(), /#\/f\/device\//);
  assert.deepEqual(errors.map(String), []);
  mark("sign-out and no browser exceptions");
} finally {
  for (const id of fixtureIds) await page.request.delete(`/api/fonts/${id}`);
  await browser.close();
}
