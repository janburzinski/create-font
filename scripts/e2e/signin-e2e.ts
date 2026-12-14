/**
 * Sign-in in a real browser, filled the ways people fill it: typed, and by password managers or browser autofill that
 * fire input events, only change, or no events at all. Every way has to sign in; a wrong password has to say so.
 * Run the dev server on 5199 (`npx vite --port 5199`; localhost uses Turnstile's test key), copy this file next to
 * exe.txt in the Playwright folder, then:
 *   bun signin-e2e.ts http://localhost:5199 "probe-$(date +%s)@example.com" "correct-horse-42" signup
 */
import { chromium } from "playwright-core";
const base = process.argv[2];
const email = process.argv[3], password = process.argv[4];
const doSignUp = process.argv[5] === "signup";
const browser = await chromium.launch({ executablePath: (await Bun.file(import.meta.dir + "/exe.txt").text()).trim() });
const results: Record<string, unknown> = {};
// done: the sign-in card is gone (signed in) or it shows an error
const settled = (page: any) => page.waitForFunction(() => !document.querySelector(".auth-card") || !!document.querySelector(".auth-error"), null, { timeout: 20000 }).catch(() => {});
async function attempt(name: string, fill: (page: any) => Promise<void>) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await ctx.addInitScript(() => localStorage.setItem("create:welcomed", "1"));
  const page = await ctx.newPage();
  const net: string[] = []; const errs: string[] = [];
  page.on("response", (r: any) => { if (r.url().includes("/api/auth/")) net.push(r.request().method() + " " + new URL(r.url()).pathname + " " + r.status()); });
  page.on("pageerror", (e: any) => errs.push(String(e)));
  page.on("console", (m: any) => { if (m.type() === "error") errs.push(m.text().slice(0, 200)); });
  await page.goto(base + "/#/sign-in"); await page.locator('input[name="email"]').waitFor({ timeout: 20000 });
  await fill(page);
  await page.locator(".auth-submit").click();
  await settled(page);
  const alert = await page.locator(".auth-error").textContent().catch(() => null);
  const url = page.url();
  const stillOnSignIn = await page.locator(".auth-card").count();
  results[name] = { url: url.replace(base, ""), stillOnSignIn: !!stillOnSignIn, alert, net, errs };
    await ctx.close();
}
if (doSignUp) {
  const ctx = await browser.newContext(); await ctx.addInitScript(() => localStorage.setItem("create:welcomed", "1"));
  const page = await ctx.newPage(); await page.goto(base + "/#/sign-in");
  await page.getByRole("button", { name: "Create account" }).first().click();
  await page.locator('input[name="email"]').fill(email); await page.locator('input[name="password"]').fill(password);
  // Turnstile's token lands in a hidden field once the check passes
  await page.waitForFunction(() => !!(document.querySelector('input[name="cf-turnstile-response"]') as HTMLInputElement | null)?.value, null, { timeout: 20000 });
  await page.locator(".auth-submit").click(); await settled(page);
  results.signup = { url: page.url().replace(base, ""), signedIn: (await page.locator(".auth-card").count()) === 0, alert: await page.locator(".auth-error").textContent().catch(() => null) };
  await ctx.close();
}
// typed like a person
await attempt("typed", async (p) => { await p.locator('input[name="email"]').pressSequentially(email, { delay: 5 }); await p.locator('input[name="password"]').pressSequentially(password, { delay: 5 }); });
// password manager: sets the value and fires input + change (1Password, Bitwarden)
await attempt("autofill-input-events", async (p) => p.evaluate(([e, pw]: string[]) => { for (const [n, v] of [["email", e], ["password", pw]]) { const el = document.querySelector('input[name="' + n + '"]') as HTMLInputElement; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!; set.call(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); } }, [email, password]));
// autofill that only fires change
await attempt("autofill-change-only", async (p) => p.evaluate(([e, pw]: string[]) => { for (const [n, v] of [["email", e], ["password", pw]]) { const el = document.querySelector('input[name="' + n + '"]') as HTMLInputElement; el.value = v; el.dispatchEvent(new Event("change", { bubbles: true })); } }, [email, password]));
// autofill with no events at all (Chrome's own autofill before a click, some extensions)
await attempt("autofill-no-events", async (p) => p.evaluate(([e, pw]: string[]) => { for (const [n, v] of [["email", e], ["password", pw]]) { (document.querySelector('input[name="' + n + '"]') as HTMLInputElement).value = v; } }, [email, password]));
// a wrong password filled without events still reaches the server as typed
await attempt("wrong-password-no-events", async (p) => p.evaluate(([e]: string[]) => { (document.querySelector('input[name="email"]') as HTMLInputElement).value = e; (document.querySelector('input[name="password"]') as HTMLInputElement).value = "not-the-password-1"; }, [email]));
const verdict: Record<string, string> = {};
for (const k of ["typed", "autofill-input-events", "autofill-change-only", "autofill-no-events"]) { const v = results[k] as any; verdict[k + " signs in"] = !v.stillOnSignIn && !v.alert ? "PASS" : "FAIL " + JSON.stringify(v); }
const w = results["wrong-password-no-events"] as any;
verdict["wrong password says so"] = w.stillOnSignIn && /don't match/.test(w.alert ?? "") ? "PASS" : "FAIL " + JSON.stringify(w);
if (doSignUp) verdict["sign-up works"] = (results.signup as any).signedIn && (results.signup as any).alert === null ? "PASS" : "FAIL " + JSON.stringify(results.signup);
console.log(JSON.stringify(verdict, null, 1));
if (Object.values(verdict).some((v) => v !== "PASS")) process.exitCode = 1;
await browser.close();
