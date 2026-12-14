/**
 * The design system at /design in a real browser: every page renders without errors, forced states draw exactly
 * like real hover and focus, search and links move between pages (and Back works), the live menu, dialog and toast
 * open, the theme switch applies, the phone layout hides the sidebar behind a button, and the app at / is untouched.
 * Run a server (dev on 5199 or a preview), copy this file next to exe.txt in the Playwright folder, then:
 *   bun design-e2e.ts http://localhost:5199
 */
import { chromium } from "playwright-core";
const base = process.argv[2] ?? "http://localhost:5199";
const browser = await chromium.launch({ executablePath: (await Bun.file(import.meta.dir + "/exe.txt").text()).trim() });
const results: Record<string, unknown> = {};
const ok = (name: string, pass: boolean, info?: unknown) => { results[name] = pass ? "PASS" : { FAIL: info }; };
const errs: string[] = [];
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });
await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
const page = await ctx.newPage();
page.on("pageerror", (e) => errs.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errs.push("console: " + m.text().slice(0, 200)); });

// every page renders a title and no errors
await page.goto(base + "/design");
await page.locator(".ds-hero").waitFor({ timeout: 20000 });
const slugs = await page.evaluate(() => [...document.querySelectorAll(".ds-nav .ds-link")].map((a) => new URL((a as HTMLAnchorElement).href).pathname));
const missing: string[] = [];
for (const path of slugs) {
  await page.goto(base + path);
  await page.locator(".ds-head h1").first().waitFor({ timeout: 10000 });
  if (path !== "/design" && !(await page.locator(".ds-section").count())) missing.push(path);
}
ok("all " + slugs.length + " pages render", slugs.length >= 18 && missing.length === 0, { slugs, missing });

// forced hover and focus match the real thing
await page.goto(base + "/design/button");
await page.locator(".ds-play .ds-stage .btn").waitFor();
const style = (sel: string) => page.evaluate((s) => { const el = document.querySelector(s)!; const c = getComputedStyle(el); return { bg: c.backgroundColor, border: c.borderColor, outline: c.outlineStyle + " " + c.outlineColor }; }, sel);
const plain = await style(".ds-play .ds-stage .btn");
await page.getByRole("button", { name: "Hover", exact: true }).click();
await page.waitForTimeout(300); // buttons fade their colours over 120 ms
const forcedHover = await style(".ds-play .ds-stage .btn");
await page.getByRole("button", { name: "Hover", exact: true }).click();
const realBtn = page.locator(".ds-section").nth(1).locator(".ds-stage .btn").first();
await realBtn.hover(); await page.waitForTimeout(250);
const realHover = await style(".ds-section:nth-of-type(2) .ds-stage .btn");
await page.mouse.move(5, 5); await page.waitForTimeout(250);
ok("forced hover draws like real hover", forcedHover.bg !== plain.bg && forcedHover.bg === realHover.bg && forcedHover.border === realHover.border, { plain, forcedHover, realHover });
await page.getByRole("button", { name: "Focus", exact: true }).click();
const forcedFocus = await style(".ds-play .ds-stage .btn");
ok("forced focus shows the focus ring", /solid/.test(forcedFocus.outline), forcedFocus);
await page.getByRole("button", { name: "Focus", exact: true }).click();

// props change the preview and the code
await page.locator(".ds-controls").getByRole("button", { name: "Primary", exact: true }).click();
await page.getByRole("button", { name: "Show code" }).first().click();
const code = await page.locator(".ds-play .ds-code").textContent();
ok("a prop changes the preview and its code", (await page.locator(".ds-play .ds-stage .btn-primary").count()) === 1 && /variant="primary"/.test(code ?? ""), code);
await page.locator(".ds-play").getByRole("button", { name: "Copy code" }).click(); await page.waitForTimeout(300);
const clip = await page.evaluate(() => navigator.clipboard.readText());
ok("copy puts the code on the clipboard", clip === code, { clip, code });

// search: "/" focuses, typing filters, Enter opens the first match
await page.locator("body").click({ position: { x: 700, y: 20 } });
await page.keyboard.press("/");
const focused = await page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
await page.keyboard.type("pop");
const shown = await page.locator(".ds-nav .ds-link").allTextContents();
await page.keyboard.press("Enter"); await page.waitForTimeout(200);
ok("search filters and Enter opens", focused === "Search the design system" && shown.length === 1 && shown[0] === "Popover" && page.url().endsWith("/design/popover"), { focused, shown, url: page.url() });

// links stay in the page; Back returns
const loads: string[] = []; page.on("load", () => loads.push(page.url()));
await page.locator(".ds-nav").getByRole("link", { name: "Dialog" }).click(); await page.waitForTimeout(200);
const atDialog = page.url().endsWith("/design/dialog") && (await page.locator(".ds-head h1").textContent()) === "Dialog";
await page.goBack(); await page.waitForTimeout(200);
ok("links and Back work without reloading", atDialog && page.url().endsWith("/design/popover") && (await page.locator(".ds-head h1").textContent()) === "Popover" && loads.length === 0, { atDialog, url: page.url(), loads });

// live components
await page.goto(base + "/design/menu");
await page.getByRole("button", { name: "Open menu" }).click();
const menuOpen = await page.locator(".menu[role=menu]:not(.ds-static)").count();
const menuFocusIn = await page.evaluate(() => !!document.activeElement?.closest(".menu"));
await page.keyboard.press("Escape");
const menuFocus = await page.evaluate(() => document.activeElement?.textContent?.trim());
ok("live menu opens and Esc returns focus", menuOpen === 1 && menuFocusIn && (await page.locator(".menu[role=menu]:not(.ds-static)").count()) === 0 && menuFocus === "Open menu", { menuOpen, menuFocusIn, menuFocus });
// the popover opens and closes too
await page.goto(base + "/design/popover");
await page.getByRole("button", { name: "Delete font" }).click();
const popOpen = await page.locator(".popover:not(.ds-static)").count();
await page.keyboard.press("Escape"); await page.waitForTimeout(100);
ok("live popover opens and Esc closes it", popOpen === 1 && (await page.locator(".popover:not(.ds-static)").count()) === 0, { popOpen });
await page.goto(base + "/design/dialog");
await page.getByRole("button", { name: "New font" }).click();
const dialogOpen = await page.evaluate(() => [...document.querySelectorAll("dialog.modal")].some((d) => (d as HTMLDialogElement).open && !d.classList.contains("ds-static") && d.matches(":modal")));
await page.keyboard.press("Escape"); await page.waitForTimeout(200);
ok("live dialog opens as a modal and closes", dialogOpen && !(await page.evaluate(() => [...document.querySelectorAll("dialog.modal:not(.ds-static)")].some((d) => (d as HTMLDialogElement).open))), { dialogOpen });
await page.goto(base + "/design/toast");
await page.getByRole("button", { name: "With an action" }).click();
await page.locator("[data-sonner-toaster] li.toast").first().waitFor({ timeout: 5000 }).catch(() => {});
ok("live toast shows", (await page.locator("[data-sonner-toaster] li.toast").count()) >= 1);

// theme switch
await page.locator(".ds-side-foot").getByRole("button", { name: "Dark" }).click(); await page.waitForTimeout(300);
const dark = await page.evaluate(() => document.documentElement.dataset.theme);
await page.locator(".ds-side-foot").getByRole("button", { name: "System" }).click();
ok("theme switch applies", dark === "dark");

// phone: sidebar behind a button
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "light" });
const mp = await phone.newPage(); mp.on("pageerror", (e) => errs.push("phone " + String(e)));
await mp.goto(base + "/design/button"); await mp.locator(".ds-head h1").waitFor();
const navHidden = !(await mp.locator(".ds-nav").isVisible());
await mp.getByRole("button", { name: "Pages" }).click();
const navShown = await mp.locator(".ds-nav").isVisible();
await mp.locator(".ds-nav").getByRole("link", { name: "Input" }).click(); await mp.waitForTimeout(200);
const noOverflow = await mp.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll(".ds-main *")].every((el) => el.closest(".ds-code, .ds-stage") || el.getBoundingClientRect().right <= innerWidth + 1));
ok("phone: pages behind a button, nothing wider than the screen", navHidden && navShown && mp.url().endsWith("/design/input") && !(await mp.locator(".ds-nav").isVisible()) && noOverflow, { navHidden, navShown, noOverflow });
await mp.screenshot({ path: (process.argv[3] ?? "/tmp") + "/design-phone.png" });
await phone.close();

// the app itself is untouched
await page.goto(base + "/");
await page.waitForTimeout(1500);
ok("the app at / still loads", (await page.locator(".ds").count()) === 0 && (await page.locator(".app, .auth, .lib-hero").count()) > 0);

ok("no page or console errors", errs.length === 0, errs);
console.log(JSON.stringify(results, null, 1));
await browser.close();
if (Object.values(results).some((v) => v !== "PASS")) process.exitCode = 1;
