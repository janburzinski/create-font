/**
 * Agent tools without an open editor: worker/mcp/headless.ts and agent-state.ts against the real
 * migrations, with bun:sqlite standing in for D1 and the LiveLink's storage. Builds a font from
 * scratch, renders, checks, exports, saves versions, undoes and redoes, and refuses to undo over an
 * edit made elsewhere. Usage: bun scripts/checks/agent-server-check.ts
 */
import assert from "node:assert/strict";
import { Database } from "bun:sqlite";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { parse } from "opentype.js";
import { serverOps } from "../../worker/mcp/headless";
import { agentState, initAgentTables, recentChanges } from "../../worker/mcp/agent-state";
import type { OpResult } from "../../src/types/agent";

const root = join(import.meta.dir, "../..");
const db = new Database(":memory:");
for (const file of readdirSync(join(root, "migrations")).filter((f) => f.endsWith(".sql")).sort()) db.exec(await Bun.file(join(root, "migrations", file)).text());
db.query(`INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u1', 'Jan', 'jan@example.com', 0, 0, 0)`).run();

// D1's API over bun:sqlite
const stmt = (sql: string, args: unknown[] = []) => ({
  bind: (...more: unknown[]) => stmt(sql, more),
  first: async () => (db.query(sql).get(...(args as never[])) ?? null),
  all: async () => ({ results: db.query(sql).all(...(args as never[])) }),
  run: async () => ({ meta: { changes: db.query(sql).run(...(args as never[])).changes } }),
});
const d1 = { prepare: (sql: string) => stmt(sql) } as unknown as D1Database;
// the LiveLink's SqlStorage over another database
const store = new Database(":memory:");
// like SqlStorage.exec, it runs at once and hands back a cursor
const sql = { exec: (q: string, ...b: unknown[]) => { const rows = /^\s*SELECT/i.test(q) ? store.query(q).all(...(b as never[])) : (store.query(q).run(...(b as never[])), []); return { toArray: () => rows }; } } as unknown as SqlStorage;
initAgentTables(sql);
const told: string[] = [];
const state = agentState(sql, "Claude", (m) => told.push(m));
const ops = serverOps(d1, { userId: "u1", email: "jan@example.com", origin: "https://create.test", client: "Claude" }, state);
const call = async (name: string, args: Record<string, unknown> = {}): Promise<OpResult & { json: any }> => {
  const r = await ops[name](args);
  return { ...r, json: r.data as any };
};
const fails = async (name: string, args: Record<string, unknown>, pattern: RegExp) => {
  await assert.rejects(() => ops[name](args), pattern);
};
const png = (r: OpResult) => {
  const bytes = Buffer.from(r.images![0].data, "base64");
  assert.equal(bytes.subarray(1, 4).toString(), "PNG");
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
};
let passed = 0;
const check = async (label: string, run: () => Promise<void>) => { await run(); passed++; console.log("ok  " + label); };

await check("21 tools", async () => assert.equal(Object.keys(ops).length, 21));

await check("basic info says create isn't open", async () => {
  const r = await call("get_basic_info");
  assert.match(r.json.working, /saved fonts/);
  assert.equal(r.json.currentFont, null);
  await fails("get_font", {}, /No font chosen yet/);
});

let id = "";
await check("create_font from scratch becomes the current font", async () => {
  const r = await call("create_font", { name: "Scratch Sans", start: "blank" });
  id = r.json.id;
  assert.match(r.summary!, /in the user's account/);
  assert.equal((await call("get_basic_info")).json.currentFont.id, id);
  const row = db.query("SELECT name, glyph_count AS n, preview FROM fonts WHERE id = ?").get(id) as { name: string; n: number };
  assert.equal(row.name, "Scratch Sans");
  // a blank font has only the accent composites waiting for their base letters
  assert.equal((await call("get_glyphs", { chars: "Hn", paths: false })).json.glyphs[0].status, "missing");
});

await check("set_glyphs draws letters, saved with a preview", async () => {
  const r = await call("set_glyphs", { glyphs: [
    { char: "H", paths: ["M0 0 L0 700", "M400 0 L400 700", "M0 350 L400 350"] },
    { char: "O", paths: "M0 350 C0 120 140 -10 280 -10 C420 -10 560 120 560 350 C560 580 420 710 280 710 C140 710 0 580 0 350 Z" },
    { char: "n", paths: ["M0 0 L0 500", "M0 330 C40 470 330 520 330 300 L330 0"] },
    { char: "o", paths: "M0 250 C0 80 100 -10 200 -10 C300 -10 400 80 400 250 C400 420 300 510 200 510 C100 510 0 420 0 250 Z" },
    { char: "e", paths: "M20 250 L380 250 C380 420 290 510 200 510 C100 510 10 420 10 250 C10 80 100 -10 210 -10 C300 -10 360 40 380 90" },
  ] });
  assert.equal(r.json.saved, true);
  assert.equal(r.json.glyphs.length, 5);
  assert.ok(r.json.glyphs.every((g: { advance: number }) => g.advance > 200));
  assert.ok((db.query("SELECT glyph_count AS n FROM fonts WHERE id = ?").get(id) as { n: number }).n >= 5);
  // the library preview writes the font's name in the font, once its letters exist
  await call("update_font", { name: "One" });
  assert.match((db.query("SELECT preview FROM fonts WHERE id = ?").get(id) as { preview: string }).preview, /"d":"M/);
  await call("update_font", { name: "Scratch Sans" });
  // accented letters follow e once it's drawn
  assert.ok((await call("get_glyphs", { chars: "é", paths: false })).json.glyphs[0].advance > 200);
});

await check("render_text and render_glyphs draw PNGs on the server", async () => {
  const t = png(await call("render_text", { text: "HOne\nnoon", guides: true }));
  assert.ok(t.width > 300 && t.height > 150);
  const g = png(await call("render_glyphs", { chars: "HOneé" }));
  assert.ok(g.width > 500);
});

await check("update_font, kerning, check_font", async () => {
  const u = await call("update_font", { params: { weight: 999, contrast: 0.3 }, info: { designer: "Claude", license: "OFL" } });
  assert.equal(u.json.params.weight, 240);
  assert.match(u.summary!, /clamped/);
  await fails("update_font", { params: { boldness: 1 } }, /Unknown param/);
  await call("set_kerning", { adjustments: [{ pair: "HO", value: -30 }] });
  assert.equal((await call("get_kerning", { pairs: ["HO"] })).json.pairs[0].adjustment, -30);
  const c = await call("check_font");
  assert.match(c.json.glyphs, /glyphs have ink/);
});

await check("export_font: otf, woff2 and a family zip", async () => {
  const o = await call("export_font");
  const bytes = Buffer.from(o.files![0].data, "base64");
  const font = parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  assert.ok(font.charToGlyph("H").index > 0 && font.charToGlyph("é").index > 0);
  const w = await call("export_font", { format: "woff2" });
  assert.equal(Buffer.from(w.files![0].data, "base64").subarray(0, 4).toString(), "wOF2");
  const z = await call("export_font", { family: { weights: [300, 400] } });
  assert.equal(z.files![0].mimeType, "application/zip");
  assert.equal(z.json.styles.length, 2);
});

await check("undo and redo step through the agent's own changes", async () => {
  const before = (await call("get_glyphs", { chars: "o" })).json.glyphs[0].paths[0].d;
  await call("set_glyphs", { glyphs: [{ char: "o", paths: "M0 250 L200 0 L400 250 L200 500 Z" }] });
  assert.notEqual((await call("get_glyphs", { chars: "o" })).json.glyphs[0].paths[0].d, before);
  const u = await call("undo");
  assert.equal(u.json.steps, 1);
  assert.equal((await call("get_glyphs", { chars: "o" })).json.glyphs[0].paths[0].d, before);
  const r = await call("redo");
  assert.equal(r.json.steps, 1);
  assert.notEqual((await call("get_glyphs", { chars: "o" })).json.glyphs[0].paths[0].d, before);
  // several steps back and forward land exactly where they started
  const font = async () => JSON.stringify((await call("get_font")).json.params) + JSON.stringify((await call("get_glyphs", { chars: "Ho" })).json.glyphs);
  const now = await font();
  assert.equal((await call("undo", { steps: 3 })).json.steps, 3);
  const back3 = await font();
  assert.notEqual(back3, now);
  assert.equal((await call("redo", { steps: 3 })).json.steps, 3);
  assert.equal(await font(), now);
  assert.equal((await call("undo", { steps: 3 })).json.steps, 3);
  assert.equal(await font(), back3);
  assert.equal((await call("redo", { steps: 10 })).json.steps, 3, "only as far as there is to redo");
});

await check("undo refuses to step over an edit made elsewhere", async () => {
  await call("set_glyphs", { glyphs: [{ char: "H", lsb: 40 }] });
  // the user changes the font in the editor meanwhile: a new revision
  db.query("UPDATE fonts SET updated_at = updated_at + 5 WHERE id = ?").run(id);
  const u = await call("undo");
  assert.equal(u.json.steps, 0);
  assert.match(u.summary!, /changed since/);
});

await check("undo stops at an edit made elsewhere between two of the agent's steps", async () => {
  await call("set_glyphs", { glyphs: [{ char: "H", lsb: 10 }] });
  db.query("UPDATE fonts SET updated_at = updated_at + 5 WHERE id = ?").run(id);
  await call("set_glyphs", { glyphs: [{ char: "H", lsb: 20 }] });
  assert.equal((await call("undo")).json.steps, 1, "its own last step");
  const second = await call("undo");
  assert.equal(second.json.steps, 0, "not past the outside edit");
  assert.match(second.summary!, /changed since/);
  assert.equal((await call("redo")).json.steps, 1);
});

await check("another app on the account keeps its own current font and undo steps", async () => {
  const other = serverOps(d1, { userId: "u1", email: "jan@example.com", origin: "https://create.test", client: "Cursor" }, agentState(sql, "Cursor", () => {}));
  await assert.rejects(() => other.get_font({}), /No font chosen yet/);
  const u = await other.undo({ fontId: id });
  assert.equal((u.data as { steps: number }).steps, 0, "Claude's steps aren't Cursor's to undo");
});

await check("an existing font gets a version from before the agent's first change", async () => {
  // a font the user made: open it, change it, and History has "Before Claude's changes"
  const mine = await call("create_font", { name: "Mine" });
  state.checkpointed(mine.json.id);
  db.query("INSERT INTO fonts (id, owner, name, doc, preview, glyph_count, created_at, updated_at) SELECT 'userfont', owner, 'User Font', doc, preview, glyph_count, 1, 1 FROM fonts WHERE id = ?").run(mine.json.id);
  await call("open_font", { fontId: "userfont" });
  await call("update_font", { params: { weight: 60 } });
  const versions = (await call("list_versions")).json;
  assert.equal(versions[0].label, "Before Claude's changes");
  assert.equal(versions[0].auto, false);
  await call("update_font", { params: { weight: 70 } });
  assert.equal((await call("list_versions")).json.length, 1, "one checkpoint per stretch of work");
});

await check("a version that can't be saved before the agent's change is reported, not dropped", async () => {
  const fresh = await call("create_font", { name: "Unlucky" });
  db.query("UPDATE fonts SET updated_at = 2 WHERE id = ?").run(fresh.json.id);
  // make it look like the user's font, due for a checkpoint, while saving versions fails
  store.query("DELETE FROM kv WHERE key = ?").run(`checkpoint:Claude:${fresh.json.id}`);
  db.exec("ALTER TABLE versions RENAME TO versions_away");
  let r: Awaited<ReturnType<typeof call>>;
  try { r = await call("update_font", { params: { weight: 90 } }); } finally { db.exec("ALTER TABLE versions_away RENAME TO versions"); }
  assert.match(r.summary!, /couldn't be kept/);
  assert.equal(r.json.saved, true);
  // and the next change tries again
  await call("update_font", { params: { weight: 91 } });
  assert.equal((await call("list_versions")).json[0].label, "Before Claude's changes");
  await call("open_font", { fontId: "userfont" });
});

await check("with the version quota full, the note says to delete versions first", async () => {
  const id2 = (await call("create_font", { name: "Quota" })).json.id;
  db.query("UPDATE fonts SET updated_at = 3 WHERE id = ?").run(id2);
  store.query("DELETE FROM kv WHERE key = ?").run(`checkpoint:Claude:${id2}`);
  db.exec("CREATE TEMP TRIGGER full_quota BEFORE INSERT ON versions BEGIN SELECT RAISE(ABORT, 'storage_quota'); END");
  let r: Awaited<ReturnType<typeof call>>;
  try { r = await call("update_font", { params: { weight: 95 } }); } finally { db.exec("DROP TRIGGER full_quota"); }
  assert.match(r.summary!, /delete old versions in History/);
  await call("open_font", { fontId: "userfont" });
});

await check("save_version and restore_version", async () => {
  const v = await call("save_version", { label: "Thin" });
  await call("update_font", { params: { weight: 200 } });
  const r = await call("restore_version", { versionId: v.json.id });
  assert.match(r.summary!, /Restored “Thin”/);
  assert.equal((await call("get_font")).json.params.weight, 70);
  assert.ok((await call("list_versions")).json.some((x: { label: string }) => x.label.startsWith("Before restoring")));
  await fails("restore_version", { versionId: "nope" }, /No version nope/);
});

await check("show and open explain there's no editor; bad ids fail", async () => {
  assert.match((await call("show", { view: "glyphs" })).summary!, /isn't open/);
  await fails("open_font", { fontId: "zzz" }, /No font with id "zzz"/);
  await fails("set_glyphs", { glyphs: [{ char: "b", paths: "M0 0 L10" }] }, /expected a number/);
});

await check("tabs are told which fonts changed, and new tabs hear it too", async () => {
  const messages = told.map((m) => JSON.parse(m));
  assert.ok(messages.length > 10, "tabs were told");
  assert.ok(messages.every((m) => m.type === "agent-changes" && m.changes[0].by === "Claude"));
  const recent = recentChanges(sql);
  assert.ok(recent.some((c) => c.font === id && c.name === "Scratch Sans" && c.count > 5));
  assert.ok(recent.some((c) => c.font === "userfont"));
});

console.log(`\nagent server check: ${passed} checks passed`);
