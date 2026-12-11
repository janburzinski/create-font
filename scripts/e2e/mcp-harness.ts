/**
 * MCP test harness: signs in like a user, keeps a create tab open (where tool calls run), connects an
 * MCP client through the real OAuth flow (registration, consent page, code exchange) and saves the
 * client's credentials for scripts/e2e/mcp-call.ts. It keeps running so the editor tab stays open, and
 * serves screenshots of that tab at http://localhost:<shotPort>/shot (what the user would see).
 *
 * Usage: bun scripts/e2e/mcp-harness.ts <origin> <tools dir with pw/> [email] [password] [shotPort]
 */
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";
import { FileAuthProvider } from "./mcp-auth";

const [origin = "http://localhost:5199", toolsDir = "/private/var/folders/b2/sk0c065j5kzg4n9k5fqwsktw0000gn/T/opencode", email = "jan@bejanic.de", password = "localtestpassword", shotPort = "5300"] = process.argv.slice(2);
const pw = join(toolsDir, "pw");
const { chromium } = (await import(join(pw, "node_modules/playwright-core/index.mjs"))) as typeof import("playwright-core");
const browser = await chromium.launch({ executablePath: (await Bun.file(join(pw, "exe.txt")).text()).trim(), headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "dark" });
const editor = await context.newPage();
const logs: string[] = [];
editor.on("pageerror", (e) => logs.push("pageerror: " + String(e)));
editor.on("console", (m) => { if (m.type() === "error" && !/WebSocket|Failed to load resource/.test(m.text())) logs.push("console: " + m.text()); });

// 1. sign in, like a person would
await editor.goto(`${origin}/#/sign-in`);
await editor.locator(".auth, .library").first().waitFor({ timeout: 30000 });
if (await editor.locator(".auth").count()) {
  await editor.fill("input[name=email]", email);
  await editor.fill("input[name=password]", password);
  await editor.click(".auth-submit");
}
await editor.locator(".library, .lib-hero, .card").first().waitFor({ timeout: 30000 });
console.log("signed in as", email);

// 2. connect an MCP client through OAuth; the consent page is answered in the same browser
async function authorizeClient(file: string, clientName: string, stay = true) {
const auth = new FileAuthProvider(file, "http://127.0.0.1:53682/callback", clientName);
let code: string | null = null;
auth.onRedirect = async (url) => {
  const consent = await context.newPage();
  // a local callback server, like a real CLI client runs
  let receive: (code: string) => void = () => {};
  const callback = new Promise<string>((resolve) => (receive = resolve));
  const server = Bun.serve({
    port: 53682,
    hostname: "127.0.0.1",
    fetch(request) {
      const url = new URL(request.url);
      receive(url.searchParams.get("code") ?? "");
      return new Response(url.searchParams.get("error") ? "Denied." : "Connected. You can close this window.");
    },
  });
  await consent.goto(url.toString());
  await consent.getByRole("button", { name: "Allow" }).waitFor({ timeout: 20000 });
  await consent.screenshot({ path: join(toolsDir, "mcp-consent.png") });
  if (!stay) await consent.getByRole("checkbox").uncheck();
  await consent.getByRole("button", { name: "Allow" }).click();
  code = await Promise.race([callback, new Promise<string>((_, no) => setTimeout(() => no(new Error("no callback after Allow; page is at " + consent.url())), 15000))]);
  console.log("got authorization code");
  await consent.close();
  void server.stop();
};
const connect = async () => {
  const client = new Client({ name: "create-harness", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), { authProvider: auth });
  try {
    await client.connect(transport);
    return client;
  } catch (error) {
    if (!(error instanceof UnauthorizedError) || !code) throw error;
    await transport.finishAuth(code);
    const again = new Client({ name: "create-harness", version: "1.0.0" });
    await again.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), { authProvider: auth }));
    return again;
  }
};
return connect();
}
const client = await authorizeClient(join(toolsDir, "mcp-auth.json"), "create test client");
const tools = await client.listTools();
console.log("connected over OAuth:", tools.tools.length, "tools");
const info = await client.callTool({ name: "get_basic_info", arguments: {} });
console.log("get_basic_info:", String((info.content as { text?: string }[])[0]?.text ?? "").slice(0, 200).replace(/\s+/g, " "));
await client.close();

// 3. keep the editor tab open and show what the user sees
Bun.serve({
  port: Number(shotPort),
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/shot") return new Response(await editor.screenshot(), { headers: { "content-type": "image/png" } });
    if (url.pathname === "/logs") return Response.json(logs);
    if (url.pathname === "/url") return new Response(editor.url());
    // test hooks: close the create tab (agents get "create isn't open") and open it again
    // what the user's editor holds right now (to check that tool calls really landed there)
    if (url.pathname === "/state") {
      const char = url.searchParams.get("char") ?? "a";
      return Response.json(await editor.evaluate(async (c) => {
        const store = await import("/src/lib/data/store.ts");
        const d = store.doc();
        return { fontId: store.fontId(), name: d?.name ?? null, glyph: d?.glyphs[c] ?? null, hash: location.hash, saveState: store.saveState() };
      }, char));
    }
    if (url.pathname === "/delete") {
      const id = url.searchParams.get("id") ?? "";
      // through the browser context's cookies, so it works whatever page the tab is on
      return new Response(String((await editor.request.delete(`${origin}/api/fonts/${id}`)).status()));
    }
    // another MCP client with its own grant: /authorize-client?file=/path/auth.json&name=Reviewer
    if (url.pathname === "/authorize-client") {
      const c = await authorizeClient(url.searchParams.get("file")!, url.searchParams.get("name") ?? "create reviewer", url.searchParams.get("stay") !== "0");
      await c.close();
      return new Response("authorized");
    }
    // run a script in the editor tab (POST body), e.g. to open a dialog before /shot
    if (url.pathname === "/eval" && request.method === "POST") {
      const code = await request.text();
      return Response.json(await editor.evaluate((src) => (0, eval)(src), code));
    }
    if (url.pathname === "/offline") { await editor.goto("about:blank"); return new Response("offline"); }
    if (url.pathname === "/online") { await editor.goto(`${origin}/#/`); await editor.locator(".library, .lib-hero, .card").first().waitFor({ timeout: 30000 }); return new Response("online"); }
    return new Response("create MCP harness: /shot, /logs, /url");
  },
});
console.log(`ready: editor tab open; screenshots at http://localhost:${shotPort}/shot`);
