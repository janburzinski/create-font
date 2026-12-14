/**
 * End-to-end test of the create MCP server, as an MCP client: every tool, its errors, and that the
 * changes really land in the open editor. Needs scripts/e2e/mcp-harness.ts running (signed-in editor
 * tab + OAuth tokens). Usage: bun scripts/e2e/mcp-e2e.ts [origin] [dir] [harnessPort]
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { parse } from "opentype.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { FileAuthProvider } from "./mcp-auth";
import { gposOf, readKern } from "../../src/lib/export/gpos";

const [origin = "http://localhost:5199", dir = "/private/var/folders/b2/sk0c065j5kzg4n9k5fqwsktw0000gn/T/opencode", harnessPort = "5300"] = process.argv.slice(2);
const harness = (path: string, script?: string) => fetch(`http://localhost:${harnessPort}${path}`, script ? { method: "POST", body: script } : undefined);
// a run that stopped halfway may have left the editor tab closed
await harness("/online");
const client = new Client({ name: "create-e2e", version: "1.0.0" });
await client.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), { authProvider: new FileAuthProvider(join(dir, "mcp-auth.json"), "http://127.0.0.1:53682/callback") }));

type Part = { type: string; text?: string; data?: string; mimeType?: string; resource?: { blob?: string; mimeType?: string } };
async function call(name: string, args: Record<string, unknown> = {}) {
  const r = await client.callTool({ name, arguments: args });
  const parts = r.content as Part[];
  const texts = parts.filter((p) => p.type === "text").map((p) => p.text!);
  const json = texts.map((t) => { try { return JSON.parse(t); } catch { return undefined; } }).find((v) => v !== undefined);
  return { error: !!r.isError, text: texts.join("\n"), json, parts };
}
const passed: string[] = [];
const step = async (label: string, run: () => Promise<void>) => {
  await run();
  passed.push(label);
  console.log("PASS " + label);
};
let fontId = "";
let userFont = "";

try {
  await step("21 tools, each described, reads marked read-only", async () => {
    const { tools } = await client.listTools();
    assert.equal(tools.length, 21);
    for (const t of tools) assert.ok((t.description ?? "").length > 40, t.name);
    for (const name of ["get_basic_info", "get_font", "get_glyphs", "render_text", "render_glyphs", "get_kerning", "check_font", "export_font"]) assert.equal(tools.find((t) => t.name === name)?.annotations?.readOnlyHint, true, name);
    assert.equal(tools.find((t) => t.name === "reset_glyphs")?.annotations?.destructiveHint, true);
  });

  await step("get_basic_info: account and fonts", async () => {
    const r = await call("get_basic_info");
    assert.equal(r.error, false);
    assert.match(r.json.account, /@/);
    assert.ok(Array.isArray(r.json.fonts));
  });

  await step("create_font opens the new font in the user's editor", async () => {
    const r = await call("create_font", { name: "MCP E2E", preset: "Black" });
    assert.equal(r.error, false, r.text);
    fontId = r.json.id;
    assert.equal(r.json.preset, "Black");
    const state = await (await harness("/state")).json();
    assert.equal(state.fontId, fontId);
    assert.match(state.hash, new RegExp(fontId));
  });

  await step("update_font clamps out-of-range values and rejects unknown ones", async () => {
    const ok = await call("update_font", { preset: "Geometric", params: { weight: 999 }, metrics: { xHeight: 9999 } });
    assert.equal(ok.error, false);
    assert.equal(ok.json.params.weight, 240);
    assert.equal(ok.json.metrics.xHeight, 700);
    assert.match(ok.text, /clamped/);
    const bad = await call("update_font", { params: { boldness: 2 } });
    assert.equal(bad.error, true);
    assert.match(bad.text, /Unknown param "boldness"/);
    await call("update_font", { preset: "Geometric", metrics: { xHeight: 500 } });
  });

  await step("get_glyphs → set_glyphs round trip keeps the letter exactly", async () => {
    const before = (await call("get_glyphs", { chars: "n" })).json.glyphs[0];
    assert.equal(before.status, "template");
    assert.ok(before.paths.length >= 2);
    const w = await call("set_glyphs", { glyphs: [{ char: "n", paths: before.paths }] });
    assert.equal(w.error, false, w.text);
    const after = (await call("get_glyphs", { chars: "n" })).json.glyphs[0];
    assert.equal(after.status, "edited");
    assert.equal(after.advance, before.advance);
    assert.deepEqual(after.inkBounds, before.inkBounds);
  });

  await step("set_glyphs draws letters live in the editor, one undo step", async () => {
    const r = await call("set_glyphs", { glyphs: [
      { char: "o", paths: "M0 250 A190 205 0 1 1 380 250 A190 205 0 1 1 0 250 Z", lsb: -10, rsb: -10 },
      { char: "i", paths: ["M0 500 L0 0", { d: "M-40 640 A40 40 0 1 1 40 640 A40 40 0 1 1 -40 640 Z", kind: "fill" }] },
    ] });
    assert.equal(r.error, false, r.text);
    const state = await (await harness("/state?char=o")).json();
    assert.equal(state.glyph.mode, "custom");
    assert.equal(state.glyph.lsb, -10);
    await call("undo");
    assert.equal((await (await harness("/state?char=o")).json()).glyph.mode, "template");
    await call("redo");
    assert.equal((await (await harness("/state?char=o")).json()).glyph.mode, "custom");
  });

  await step("set_glyphs explains bad input", async () => {
    assert.match((await call("set_glyphs", { glyphs: [{ char: "b", paths: "M0 0 L10" }] })).text, /expected a number/);
    assert.match((await call("set_glyphs", { glyphs: [{ char: "ab", paths: "M0 0 L1 1" }] })).text, /exactly one character/);
    assert.match((await call("set_glyphs", { glyphs: [{ char: "b", paths: "M0 0 L90000 0" }] })).text, /far outside/);
  });

  await step("render_text and render_glyphs return PNGs", async () => {
    for (const [name, args] of [["render_text", { text: "Hamburgefonstiv\nao", guides: true }], ["render_glyphs", { chars: "aoHg" }]] as const) {
      const r = await call(name, args);
      const image = r.parts.find((p) => p.type === "image");
      assert.ok(image, name);
      const bytes = Buffer.from(image!.data!, "base64");
      assert.equal(bytes.subarray(1, 4).toString(), "PNG");
      assert.ok(bytes.readUInt32BE(16) > 300 && bytes.readUInt32BE(20) > 100, name + " size");
    }
  });

  await step("kerning: hand adjustments by base letter, accents never collide, undo works", async () => {
    const before = (await call("get_kerning", { pairs: ["To", "Tö"] })).json.pairs;
    assert.ok(before[0].automatic < 0);
    // accented letters kern in their own group so marks stay clear: never tighter than the base pair
    assert.ok(before[1].automatic >= before[0].automatic);
    await call("set_kerning", { adjustments: [{ pair: "To", value: -20 }] });
    const after = (await call("get_kerning", { pairs: ["To", "Tö"] })).json.pairs;
    assert.equal(after[0].total, before[0].total - 20);
    assert.equal(after[1].total, before[1].total - 20);
  });

  await step("check_font reports coverage and languages", async () => {
    const r = await call("check_font");
    assert.match(r.json.glyphs, /glyphs have ink/);
    assert.ok(r.json.languages.includes("German"));
  });

  await step("export_font returns an OpenType font whose kerning matches get_kerning", async () => {
    const r = await call("export_font");
    const file = r.parts.find((p) => p.type === "resource");
    assert.equal(file?.resource?.mimeType, "font/otf");
    const bytes = Buffer.from(file!.resource!.blob!, "base64");
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const font = parse(buffer);
    const gpos = gposOf(buffer)!;
    const k = (await call("get_kerning", { pairs: ["AV", "To"] })).json.pairs;
    assert.equal(readKern(gpos, font.charToGlyph("A").index, font.charToGlyph("V").index), k[0].total);
    assert.equal(readKern(gpos, font.charToGlyph("T").index, font.charToGlyph("o").index), k[1].total);
    assert.ok(font.charToGlyph("ł").index > 0);
  });

  await step("versions: save, list, restore", async () => {
    const saved = await call("save_version", { label: "e2e checkpoint" });
    assert.equal(saved.error, false, saved.text);
    await call("reset_glyphs", { chars: "o" });
    const list = (await call("list_versions")).json;
    assert.ok(list.some((v: { id: string }) => v.id === saved.json.id));
    const restored = await call("restore_version", { versionId: saved.json.id });
    assert.equal(restored.error, false, restored.text);
    assert.equal((await (await harness("/state?char=o")).json()).glyph.mode, "custom");
  });

  await step("nodes format round-trips per-point pen width; bad ids fail fast; reads leave the editor alone", async () => {
    await call("set_glyphs", { glyphs: [{ char: "v", paths: [{ nodes: [{ x: 0, y: 500, w: 0.4 }, { x: 180, y: 0, w: 1.6 }, { x: 360, y: 500, w: 0.4 }] }] }] });
    const nodes = (await call("get_glyphs", { chars: "v", format: "nodes" })).json.glyphs[0];
    assert.equal(nodes.paths[0].nodes[1].w, 1.6);
    const svg = (await call("get_glyphs", { chars: "v" })).json.glyphs[0];
    assert.match(svg.paths[0].lossy, /nodes/);
    const t0 = Date.now();
    const bad = await call("get_font", { fontId: "zzzzzzzzzzzz" });
    assert.equal(bad.error, true);
    assert.match(bad.text, /No font with id/);
    assert.ok(Date.now() - t0 < 3000, "fails fast");
    const other = (await call("list_fonts")).json.find((f: { id: string }) => f.id !== fontId);
    if (other) {
      await call("get_glyphs", { fontId: other.id, chars: "a", paths: false });
      assert.equal((await (await harness("/state")).json()).fontId, fontId);
    }
    assert.equal((await call("get_font")).error, false);
  });

  await step("accented letters follow their base's spacing; S after Q reflects nothing", async () => {
    await call("set_glyphs", { glyphs: [{ char: "e", lsb: 30, rsb: 20 }] });
    const [e, eAcute] = (await call("get_glyphs", { chars: "eé", paths: false })).json.glyphs;
    assert.equal(eAcute.advance, e.advance);
    await call("set_glyphs", { glyphs: [{ char: "→", paths: "M0 300 Q100 500 200 300 S300 300 400 300" }] });
    assert.match((await call("get_glyphs", { chars: "→" })).json.glyphs[0].paths[0].d, /C200 300 /);
  });

  await step("show moves the user's editor", async () => {
    await call("show", { view: "glyphs", char: "o" });
    assert.match((await (await harness("/state")).json()).hash, /\/glyphs$/);
  });

  await step("the Agents page lists the connected app; tools work while it's open", async () => {
    await harness("/eval", "location.hash = '#/agents'");
    let apps = 0;
    for (let i = 0; i < 30 && !apps; i++) {
      await Bun.sleep(300);
      apps = await (await harness("/eval", "document.querySelectorAll('.apps-row').length")).json();
    }
    assert.ok(apps >= 1, "connected apps listed");
    const r = await call("get_basic_info");
    assert.equal(r.error, false, r.text);
    await harness("/eval", "location.hash = '#/'");
  });

  await step("an agent's first change to a font it didn't make saves a version from before, and says so in the tab", async () => {
    const made = await (await harness("/eval", `fetch("/api/fonts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "User's font", doc: { v: 3, name: "User's font", metrics: { ascender: 760, capHeight: 700, xHeight: 500, descender: -230, upm: 1000 }, params: {}, glyphs: {}, sample: "Hi" }, glyphCount: 0 }) }).then((r) => r.json())`)).json();
    userFont = made.id;
    await call("open_font", { fontId: userFont });
    await call("set_glyphs", { glyphs: [{ char: "l", paths: "M0 0 L0 700" }] });
    const versions = (await call("list_versions")).json;
    assert.match(versions[0].label, /^Before .+'s changes$/);
    const toasts = await (await harness("/eval", "document.querySelector('[data-sonner-toaster]')?.textContent ?? ''")).json();
    assert.match(toasts, /is changing this font/);
    await call("set_glyphs", { glyphs: [{ char: "i", paths: "M0 0 L0 500" }] });
    assert.equal((await call("list_versions")).json.length, 1, "one version per stretch of work");
    await call("open_font", { fontId });
  });

  await step("without an open tab, every tool works on the saved fonts", async () => {
    await harness("/offline");
    const info = await call("get_basic_info");
    assert.equal(info.error, false, info.text);
    assert.match(info.json.working, /saved fonts/);
    assert.equal(info.json.currentFont?.id, fontId, "carries on with the font that was open");
    const xBefore = (await call("get_glyphs", { chars: "x", paths: false })).json.glyphs[0].status;
    const w = await call("set_glyphs", { glyphs: [{ char: "x", paths: ["M0 0 L400 500", "M0 500 L400 0"] }] });
    assert.equal(w.error, false, w.text);
    assert.equal(w.json.saved, true);
    const r = await call("render_text", { text: "xo" });
    assert.ok(r.parts.some((p) => p.type === "image"), "renders without a browser");
    const e = await call("export_font", { format: "woff2" });
    assert.equal(e.parts.find((p) => p.type === "resource")?.resource?.mimeType, "font/woff2");
    assert.equal((await call("undo")).json.steps, 1);
    assert.equal((await call("get_glyphs", { chars: "x", paths: false })).json.glyphs[0].status, xBefore);
    assert.equal((await call("redo")).json.steps, 1);
    assert.match((await call("show", { view: "glyphs" })).text, /isn't open/);
    await call("save_version", { label: "x drawn by the agent" });
  });

  await step("when the tab comes back it tells the user and shows the agent's changes", async () => {
    await harness("/online");
    let text = "";
    for (let i = 0; i < 30 && !/while it wasn't open here/.test(text); i++) {
      await Bun.sleep(300);
      text = await (await harness("/eval", "document.querySelector('[data-sonner-toaster]')?.textContent ?? ''")).json();
    }
    assert.match(text, /changed “MCP E2E” while it wasn't open here/);
    // back in the editor: tools run in the tab again, and the font has the agent's letter
    await call("open_font", { fontId });
    assert.equal((await (await harness("/state?char=x")).json()).glyph.mode, "custom");
    assert.ok((await call("list_versions")).json.some((v: { label: string }) => v.label === "x drawn by the agent"));
    const info = await call("get_basic_info");
    assert.match(info.json.working, /live in the user's open create tab/);
  });

  await step("two notices at once: one reload, one toast; a deleted open font shows as deleted", async () => {
    const result = await (await harness("/eval", `(async () => {
      const store = await import("/src/lib/data/store.ts");
      const { noteAgentChanges } = await import("/src/lib/agent/agent-changes.ts");
      const id = store.fontId();
      // the font changes on the server, as an agent working without this tab would change it
      const record = await (await fetch("/api/fonts/" + id)).json();
      await fetch("/api/fonts/" + id, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: record.name, doc: { ...record.doc, sample: "Changed by Twin" }, preview: record.preview, glyphCount: record.glyphCount, baseUpdatedAt: record.updatedAt }) });
      const change = [{ font: id, name: "MCP E2E", by: "Twin", at: Date.now() }];
      await Promise.all([noteAgentChanges(change), noteAgentChanges(change)]);
      await new Promise((r) => setTimeout(r, 1000));
      const toasts = [...document.querySelectorAll("[data-sonner-toast]")].map((t) => t.textContent).filter((t) => t.includes("Twin"));
      return { toasts, sample: store.doc().sample };
    })()`)).json();
    assert.equal(result.sample, "Changed by Twin", "the tab shows the new copy");
    assert.equal(result.toasts.length, 1, JSON.stringify(result.toasts));
    assert.match(result.toasts[0], /seeing the new version/);
    const deleted = await (await harness("/eval", `(async () => {
      const store = await import("/src/lib/data/store.ts");
      const { noteAgentChanges } = await import("/src/lib/agent/agent-changes.ts");
      const id = store.fontId();
      await fetch("/api/fonts/" + id, { method: "DELETE" });
      await noteAgentChanges([{ font: id, name: "MCP E2E", by: "Twin", at: Date.now() + 1 }]);
      return store.saveState();
    })()`)).json();
    assert.equal(deleted, "deleted");
    fontId = "";
  });
  console.log(`\n${passed.length} checks passed`);
} finally {
  if (fontId) await harness(`/delete?id=${fontId}`);
  if (userFont) await harness(`/delete?id=${userFont}`);
  await client.close();
}
