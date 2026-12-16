import { compressFont } from "../utils/font-compression";
import type { FontDoc, FontSummary, VersionSummary } from "../../src/types/font";
import type { AgentBackend, AgentFont, OpResult } from "../../src/types/agent";
import { createOps, fail } from "../../src/lib/agent/ops";
import { normalizeDoc, payloadOf } from "../../src/lib/font/doc";
import { buildFiles } from "../../src/lib/export/webfont";
import { FONT_SUMMARY_COLUMNS, MAX_BODY } from "../constants/fonts";
import type { AgentMeta, AgentState } from "../types/mcp";

/**
 * Agent tools when no create tab is open: the same tools (src/lib/agent/ops.ts) on the saved fonts in
 * D1. Every change is checked against the font's revision, so it never overwrites an edit made in the
 * meantime, and recorded so undo and redo work here too.
 */

const STEPS_KEPT = 30;

function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((byte) => "abcdefghijklmnopqrstuvwxyz0123456789"[byte % 36]).join("");
}

const quota = (error: unknown) => String(error).includes("storage_quota");

export function serverOps(db: D1Database, meta: AgentMeta, state: AgentState) {
  const owner = meta.userId;
  const client = meta.client || "An agent";

  async function load(id: string) {
    const row = await db.prepare("SELECT doc, updated_at AS rev FROM fonts WHERE id = ? AND owner = ?").bind(id, owner).first<{ doc: string; rev: number }>();
    if (!row) fail(`No font with id "${id}" in this account (see list_fonts)`);
    return { doc: normalizeDoc(JSON.parse(row.doc)), raw: row.doc, rev: row.rev };
  }

  /** The font asked for, or the one the agent worked on last. */
  async function resolve(id: string | undefined) {
    const wanted = id ?? state.current();
    if (!wanted) fail("No font chosen yet. Pass fontId (see list_fonts), or call open_font or create_font first.");
    return wanted;
  }

  function stored(doc: FontDoc) {
    const payload = payloadOf(doc);
    const json = JSON.stringify(doc);
    if (json.length + (payload.preview?.length ?? 0) > MAX_BODY) fail("The font would be too large to save");
    return { json, preview: payload.preview, glyphCount: payload.glyphCount };
  }

  /** Writes a document if the font is still at revision rev; the new revision, or null if it moved on. */
  async function write(id: string, doc: FontDoc, rev: number): Promise<number | null> {
    const s = stored(doc);
    const row = await db
      .prepare(`UPDATE fonts SET name = ?, doc = ?, preview = ?, glyph_count = ?, updated_at = max(?, updated_at + 1)
                WHERE id = ? AND owner = ? AND updated_at = ? RETURNING updated_at AS rev`)
      .bind(doc.name.trim().slice(0, 80) || "Untitled", s.json, s.preview, s.glyphCount, Date.now(), id, owner, rev)
      .first<{ rev: number }>();
    return row?.rev ?? null;
  }

  async function addVersion(id: string, doc: FontDoc, label: string, auto: boolean): Promise<VersionSummary> {
    const s = stored(doc);
    const vid = newId(), now = Date.now();
    try {
      const inserted = await db
        .prepare(`INSERT INTO versions (id, font_id, owner, label, doc, preview, auto, created_at)
                  SELECT ?, id, owner, ?, ?, ?, ?, ? FROM fonts WHERE id = ? AND owner = ? RETURNING id`)
        .bind(vid, label.slice(0, 80), s.json, s.preview, auto ? 1 : 0, now, id, owner)
        .first<{ id: string }>();
      if (!inserted) fail(`No font with id "${id}" in this account (see list_fonts)`);
    } catch (error) {
      if (quota(error)) fail("This account has reached its limit of saved versions; delete some in History first.");
      throw error;
    }
    return { id: vid, label: label.slice(0, 80), preview: s.preview, auto, createdAt: now };
  }

  /**
   * Applies a change on the latest revision, retried if the font moved on in between (a change is a
   * function of the font, so it applies cleanly to the newer one). attempts: 1 for changes that don't
   * look at the font, like restoring a version, which must not land on top of an edit they never saw.
   */
  async function change(id: string, fn: (d: FontDoc) => FontDoc, attempts = 3) {
    for (let attempt = 0; attempt < attempts; attempt++) {
      const cur = await load(id);
      const next = fn(cur.doc);
      if (next === cur.doc) return { doc: cur.doc, rev: cur.rev };
      const rev = await write(id, next, cur.rev);
      if (rev === null) continue;
      // the write proved cur was the font just before it: that's the version to keep
      let note: string | undefined;
      if (state.checkpointDue(id)) {
        try {
          await addVersion(id, cur.doc, `Before ${client}'s changes`, false);
          state.checkpointed(id);
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          console.error("agent checkpoint not saved", id, reason);
          note = `Saved, but the version from before your changes couldn't be kept (${reason}). ` + (reason.includes("limit of saved versions") ? "Ask the user to delete old versions in History before saving more; undo still works." : "save_version can make one now; undo still works.");
        }
      }
      state.pushStep(id, cur.raw, JSON.stringify(next), cur.rev, rev, STEPS_KEPT);
      state.changed(id, next.name, client);
      return { doc: next, rev, note };
    }
    return fail(attempts === 1 ? "The font changed while this ran, so nothing was restored. Check it with get_font and try again." : "The font kept changing while this ran (someone is editing it). Check it with get_font and try again.");
  }

  const backend: AgentBackend = {
    where: "server",
    account: meta.email,
    editorUrl: meta.origin,
    async current() {
      const id = state.current();
      if (!id) return null;
      const row = await db.prepare("SELECT name FROM fonts WHERE id = ? AND owner = ?").bind(id, owner).first<{ name: string }>();
      return row ? { id, name: row.name } : null;
    },
    async listFonts() {
      const { results } = await db.prepare(`SELECT ${FONT_SUMMARY_COLUMNS} FROM fonts WHERE owner = ? ORDER BY updated_at DESC, rowid LIMIT 200`).bind(owner).all<FontSummary>();
      return results;
    },
    async read(id): Promise<AgentFont> {
      const fid = await resolve(id);
      return { id: fid, doc: (await load(fid)).doc, open: false };
    },
    async edit(id, fn) {
      const fid = await resolve(id);
      const { doc, note } = await change(fid, fn);
      state.setCurrent(fid);
      return { id: fid, doc, open: false, saved: true, ...(note ? { note } : {}) };
    },
    async create(doc) {
      const s = stored(doc);
      const id = newId(), now = Date.now();
      try {
        await db.prepare("INSERT INTO fonts (id, owner, name, doc, preview, glyph_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
          .bind(id, owner, doc.name.trim().slice(0, 80) || "Untitled", s.json, s.preview, s.glyphCount, now, now).run();
      } catch (error) {
        if (quota(error)) fail("This account has reached its limit of 200 fonts; delete some first.");
        throw error;
      }
      state.setCurrent(id);
      // a new font has nothing from before to keep
      state.checkpointed(id);
      state.changed(id, doc.name, client);
      return { id, doc, open: false };
    },
    async open(id) {
      const { doc } = await load(id);
      state.setCurrent(id);
      return { id, doc, open: false };
    },
    async versions(id) {
      const fid = await resolve(id);
      await load(fid);
      const { results } = await db
        .prepare("SELECT id, label, preview, auto, created_at AS createdAt FROM versions WHERE font_id = ? AND owner = ? ORDER BY created_at DESC LIMIT 300")
        .bind(fid, owner).all<VersionSummary & { auto: number | boolean }>();
      return results.map((v) => ({ ...v, auto: !!v.auto }));
    },
    async snapshot(id, label) {
      const fid = await resolve(id);
      const { doc } = await load(fid);
      if (!label) {
        const { results } = await db.prepare("SELECT label FROM versions WHERE font_id = ? AND owner = ?").bind(fid, owner).all<{ label: string }>();
        label = `Version ${Math.max(0, ...results.map((v) => Number(/^Version (\d+)$/.exec(v.label)?.[1] ?? 0))) + 1}`;
      }
      return addVersion(fid, doc, label, false);
    },
    async restore(id, versionId) {
      const fid = await resolve(id);
      const v = await db.prepare("SELECT label, doc FROM versions WHERE id = ? AND font_id = ? AND owner = ?").bind(versionId, fid, owner).first<{ label: string; doc: string }>();
      if (!v) fail(`No version ${versionId} on this font (see list_versions)`);
      await addVersion(fid, (await load(fid)).doc, `Before restoring “${v.label}”`, true);
      const { note } = await change(fid, () => normalizeDoc(JSON.parse(v.doc)), 1);
      state.setCurrent(fid);
      return { label: v.label, saved: true, ...(note ? { note } : {}) };
    },
    async step(id, direction, steps) {
      const fid = await resolve(id);
      let done = 0;
      let reason: string | undefined;
      for (; done < steps; done++) {
        const step = state.nextStep(fid, direction);
        if (!step) { reason = done ? undefined : direction === "undo" ? "Nothing to undo: no changes made here since create was last open." : "Nothing to redo."; break; }
        const cur = await load(fid);
        if (cur.rev !== step.rev) {
          reason = `The font was changed since (in the editor or by another app), so ${direction} can't step back safely. list_versions and restore_version can.`;
          break;
        }
        const doc = normalizeDoc(JSON.parse(step.doc));
        const rev = await write(fid, doc, cur.rev);
        if (rev === null) { reason = "The font changed while this ran; check it with get_font."; break; }
        state.moveStep(fid, step.seq, direction, rev);
        state.changed(fid, doc.name, client);
      }
      state.setCurrent(fid);
      return { steps: done, saved: true, ...(reason ? { reason } : {}) };
    },
    async show(id) {
      if (id) { await load(id); state.setCurrent(id); }
      return "create isn't open in a browser, so there's nothing on screen to move. The font is saved; the user sees your changes when they open it.";
    },
    async build(doc, formats) {
      return buildFiles(doc, formats, compressFont);
    },
  };
  return createOps(backend);
}

export async function runServerOp(db: D1Database, meta: AgentMeta, state: AgentState, op: string, args: Record<string, unknown>): Promise<OpResult> {
  const fn = serverOps(db, meta, state)[op];
  if (!fn) throw new Error(`Unknown tool "${op}"`);
  return fn(args ?? {});
}
