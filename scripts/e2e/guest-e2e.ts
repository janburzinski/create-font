
/**
 * Without an account: straight into the editor, the font kept in this browser, and moved into the account on sign-in.
 * Usage: bun scripts/e2e/guest-e2e.ts <origin> <OpenCode temp directory with pw/>
 */
import { join } from "node:path";
const [origin = "http://localhost:5199", toolsDir = "/private/var/folders/b2/sk0c065j5kzg4n9k5fqwsktw0000gn/T/opencode"] = process.argv.slice(2);
const pw = join(toolsDir, "pw");
const { chromium } = await import(join(pw, "node_modules/playwright-core/index.mjs")) as typeof import("playwright-core");
const browser = await chromium.launch({ executablePath: (await Bun.file(join(pw, "exe.txt")).text()).trim(), headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: "dark" });
const errors: string[] = [];
const fontCalls: string[] = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error" && !/WebSocket|Failed to load resource/.test(m.text())) errors.push(m.text()); });
page.on("request", (r) => { if (/\/api\/(fonts|versions)/.test(r.url())) fontCalls.push(r.method() + " " + r.url().replace(/^.*\/api/, "")); });
const out: string[] = [];
const ok = (l: string, c: boolean, i: unknown = "") => { const line = (c ? "PASS " : "FAIL ") + l + (i === "" ? "" : " " + JSON.stringify(i)); out.push(line); console.log(line); };
process.on("unhandledRejection", () => {});
const settings = () => page.getByRole("button", { name: /^Account and settings/ });
async function fromMenu(name: string | RegExp) {
  await settings().click();
  await page.getByRole("menu", { name: "Account and settings" }).getByRole("menuitem", { name }).click();
}
try {
await page.goto(`${origin}/`);
await page.waitForSelector(".stage .letter", { timeout: 20000 });
ok("visitors land straight in the editor", page.url().endsWith("#/f/device/design"), page.url());
await settings().click();
const signInItem = await page.getByRole("menu", { name: "Account and settings" }).getByRole("menuitem", { name: /^(Sign in|Save to account)$/ }).count();
await page.keyboard.press("Escape");
ok("account menu: Sign in, no History", signInItem === 1 && !(await page.$("[title='Versions of this font']")));
ok("dock is there", (await page.$$(".dock > a.section")).length === 4);
// edit and keep it
await page.fill(".name-input", "Guest Sans"); await page.keyboard.press("Enter");
await page.click(".ruler-track >> nth=0", { position: { x: 220, y: 10 } });
await page.waitForTimeout(1600);
const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("create:device-font") ?? "null"));
ok("edits are kept in this browser", stored?.name === "Guest Sans" && typeof stored?.params?.weight === "number", { name: stored?.name, weight: stored?.params?.weight });
const weight = stored?.params?.weight;
await page.reload(); await page.waitForSelector(".stage .letter", { timeout: 20000 });
ok("still there after a reload", (await page.inputValue(".name-input")) === "Guest Sans" && (await page.evaluate(() => JSON.parse(localStorage.getItem("create:device-font")!).params.weight)) === weight);
// other sections + export
for (const v of ["Glyphs", "Write", "Test"]) { await page.click(".dock .section[aria-label=" + v + "]"); await page.waitForSelector({ Glyphs: ".glyphs", Write: ".write", Test: ".test" }[v]!, { timeout: 10000 }); }
const download = page.waitForEvent("download", { timeout: 10000 });
await page.getByRole("button", { name: "Export .otf" }).click();
const file = await download;
ok("export works without an account", /\.otf$/.test(file.suggestedFilename()), file.suggestedFilename());
await page.getByRole("button", { name: "Preview", exact: true }).click();
ok("preview works", !!(await page.waitForSelector("dialog.preview-sheet[open]", { timeout: 5000 })));
await page.keyboard.press("Escape");
// other addresses lead back to the device font
for (const hash of ["#/", "#/f/someone-elses-font/glyphs"]) {
  await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForTimeout(400);
  ok("address " + hash + " leads to the device font", page.url().includes("#/f/device/"), page.url());
}
ok("no account requests at all while signed out", fontCalls.length === 0, fontCalls);
// sign-in page and back
await fromMenu(/^(Sign in|Save to account)$/); await page.waitForSelector(".auth");
ok("sign-in page mentions the font moves along", /moves into the account you sign in to/.test(await page.textContent(".auth-alt") ?? ""));
await page.click("text=Continue without an account"); await page.waitForSelector(".stage .letter");
ok("continue without an account returns to the editor", page.url().includes("#/f/device/"));
// sign in: the font moves into the account
await fromMenu(/^(Sign in|Save to account)$/); await page.waitForSelector(".auth");
await page.fill("input[name=email]", "jan@bejanic.de"); await page.fill("input[name=password]", "localtestpassword"); await page.click(".auth-submit");
await page.waitForFunction(() => /#\/f\/(?!device)[a-z0-9]+\//.test(location.hash), null, { timeout: 15000 });
await page.waitForSelector(".stage .letter", { timeout: 15000 });
const newId = await page.evaluate(() => location.hash.split("/")[2]);
const moved = await page.evaluate(async (id) => (await (await fetch("/api/fonts/" + id, { cache: "no-store" })).json()), newId);
ok("after sign-in the font is in the account and open", moved.name === "Guest Sans" && moved.doc.params.weight === weight, { name: moved.name, id: newId });
ok("the browser copy is gone (it lives in the account now)", (await page.evaluate(() => localStorage.getItem("create:device-font"))) === null);
ok("History is back for account fonts", !!(await page.$("[title='Versions of this font']")));
const toastText = await page.$$eval(".toast", (els) => els.map((e) => e.textContent).join(" | "));
ok("tells you it moved", /Saved “Guest Sans” to your account/.test(toastText), toastText);
await page.evaluate(() => { location.hash = "#/sign-in"; });
await page.waitForSelector(".card, .lib-hero", { timeout: 10000 });
ok("the sign-in address leads to the library when already signed in", page.url().endsWith("#/"), page.url());
const listed = await page.evaluate(async () => (await (await fetch("/api/fonts", { cache: "no-store" })).json()));
const accountFont = (Array.isArray(listed) ? listed : listed.fonts).find((font: { id: string }) => font.id !== newId);
// clean up the moved font, sign out → back to a fresh device font
await page.evaluate(async (id) => fetch("/api/fonts/" + id, { method: "DELETE" }), newId);
await page.click(".wordmark"); await page.waitForSelector(".card, .lib-hero", { timeout: 10000 });
await fromMenu("Sign out");
await page.waitForSelector(".stage .letter", { timeout: 15000 });
ok("signing out leads back to the editor with a fresh font", page.url().includes("#/f/device/") && (await page.inputValue(".name-input")) === "Untitled", await page.inputValue(".name-input"));
// a damaged copy in this browser never breaks the editor
await page.evaluate(() => localStorage.setItem("create:device-font", JSON.stringify({ name: "Broken", glyphs: "nope" })));
await page.reload(); await page.waitForSelector(".stage .letter", { timeout: 15000 });
ok("a damaged browser copy opens a fresh font instead", (await page.inputValue(".name-input")) === "Untitled");
// signed out on an account font's address: sent to the editor, and back to that font after signing in
await page.goto(`${origin}/#/f/${accountFont.id}/glyphs`);
await page.waitForFunction(() => location.hash.startsWith("#/f/device/"), null, { timeout: 10000 });
ok("an account font's address leads to the device font while signed out", page.url().endsWith("#/f/device/glyphs"), page.url());
await fromMenu(/^(Sign in|Save to account)$/); await page.waitForSelector(".auth");
await page.fill("input[name=email]", "jan@bejanic.de"); await page.fill("input[name=password]", "localtestpassword"); await page.click(".auth-submit");
await page.waitForFunction((id) => location.hash.startsWith(`#/f/${id}/`), accountFont.id, { timeout: 15000 });
await page.waitForSelector(".glyphs", { timeout: 15000 });
ok("after signing in it reopens the font you came for", page.url().endsWith(`#/f/${accountFont.id}/glyphs`), page.url());
ok("the damaged copy was cleared, not moved", (await page.evaluate(() => localStorage.getItem("create:device-font"))) === null);
const after = await page.evaluate(async () => (await (await fetch("/api/fonts", { cache: "no-store" })).json()));
ok("no extra font was created from it", (Array.isArray(after) ? after : after.fonts).length === (Array.isArray(listed) ? listed : listed.fonts).length - 1);
ok("no console errors", errors.length === 0, errors.slice(0, 3));
} catch (e) {
  process.exitCode = 1;
  console.log("STOPPED: " + String(e).split("\n")[0], "url:", page.url());
  console.log("body:", (await page.textContent("body"))?.replace(/\s+/g, " ").slice(0, 200));
  console.log("errors:", errors.slice(0, 3).join(" | "), "toasts:", await page.$$eval(".toast", (els) => els.map((e) => e.textContent).join(" | ")));
  }
await browser.close();

if (out.some((line) => line.startsWith("FAIL"))) process.exitCode = 1;
