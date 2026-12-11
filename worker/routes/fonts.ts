import type { FontSummary } from "../../src/types/font";
import { FONT_SUMMARY_COLUMNS } from "../constants/fonts";
import type { FontRoute, VersionRow } from "../types/fonts";
import { cleanName, readBody, readDocument } from "../utils/font-body";
import { fontListTag, fontTag, revalidateFontJson } from "../utils/font-cache";
import { HttpError, json } from "../utils/http";

export const fontRoutes: Record<string, FontRoute | undefined> = {
  async "GET /fonts"({ request, db, owner }) {
    const { results } = await db
      .prepare(`SELECT ${FONT_SUMMARY_COLUMNS} FROM fonts WHERE owner = ? ORDER BY updated_at DESC, rowid LIMIT 200`)
      .bind(owner)
      .all<FontSummary>();
    return revalidateFontJson(request, await fontListTag(owner, results), () => results);
  },

  async "POST /fonts"({ request, db, owner }) {
    const { body, doc, preview } = await readDocument(request);
    const id = newId();
    const now = Date.now();
    const name = cleanName(body.name);
    const glyphCount = Number(body.glyphCount) || 0;
    await db
      .prepare("INSERT INTO fonts (id, owner, name, doc, preview, glyph_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(id, owner, name, doc, preview, glyphCount, now, now)
      .run();
    return json({ id, name, preview, glyphCount, createdAt: now, updatedAt: now }, 201);
  },

  async "GET /fonts/:id"({ request, db, owner, id }) {
    const row = await db.prepare(`SELECT ${FONT_SUMMARY_COLUMNS}, doc FROM fonts WHERE id = ? AND owner = ?`)
      .bind(id, owner)
      .first<FontSummary & { doc: string }>();
    if (!row) throw new HttpError(404, "Font not found");
    return revalidateFontJson(request, fontTag(row), () => ({ ...row, doc: JSON.parse(row.doc) }));
  },

  async "PUT /fonts/:id"({ request, db, owner, id }) {
    const { body, doc, preview } = await readDocument(request);
    const base = typeof body.baseUpdatedAt === "number" ? body.baseUpdatedAt : null;
    // a malformed revision must not turn into an unconditional overwrite
    if (body.baseUpdatedAt !== undefined && body.baseUpdatedAt !== null && !(base !== null && Number.isSafeInteger(base) && base >= 0)) {
      throw new HttpError(400, "Invalid revision");
    }
    // Keep revisions increasing even if two saves land in the same millisecond.
    const saved = await db
      .prepare(`UPDATE fonts SET name = ?, doc = ?, preview = ?, glyph_count = ?, updated_at = max(?, updated_at + 1)
                WHERE id = ? AND owner = ? AND (? = 1 OR updated_at = ?) RETURNING updated_at AS updatedAt`)
      .bind(cleanName(body.name), doc, preview, Number(body.glyphCount) || 0, Date.now(), id, owner, base === null ? 1 : 0, base)
      .first<Pick<FontSummary, "updatedAt">>();
    if (saved) return json({ ok: true, updatedAt: saved.updatedAt });
    if (base === null) throw new HttpError(404, "Font not found");
    const current = await db.prepare("SELECT updated_at AS updatedAt FROM fonts WHERE id = ? AND owner = ?")
      .bind(id, owner)
      .first<Pick<FontSummary, "updatedAt">>();
    if (!current) throw new HttpError(404, "Font not found");
    return json({ error: "This font was changed somewhere else", updatedAt: current.updatedAt }, 409);
  },

  async "DELETE /fonts/:id"({ db, owner, id }) {
    const result = await db.prepare("DELETE FROM fonts WHERE id = ? AND owner = ?").bind(id, owner).run();
    if (!result.meta.changes) throw new HttpError(404, "Font not found");
    return json({ ok: true });
  },

  async "GET /fonts/:id/versions"({ db, owner, id }) {
    // A left join distinguishes an owned font with no history from a missing font.
    const { results } = await db
      .prepare(`SELECT v.id, v.label, v.preview, v.auto, v.created_at AS createdAt
                FROM fonts f LEFT JOIN versions v ON v.font_id = f.id AND v.owner = f.owner
                WHERE f.id = ? AND f.owner = ? ORDER BY v.created_at DESC LIMIT 300`)
      .bind(id, owner)
      .all<VersionRow | { id: null }>();
    if (!results.length) throw new HttpError(404, "Font not found");
    return json(results.filter((row) => row.id !== null).map((row) => ({ ...row, auto: !!row.auto })));
  },

  async "POST /fonts/:id/versions"({ request, db, owner, id }) {
    const { body, doc, preview } = await readDocument(request);
    const vid = newId();
    const now = Date.now();
    const auto = !!body.auto;
    const label = cleanName(body.label, auto ? "Autosave" : "Version");
    // An insert trigger keeps the newest 60 automatic snapshots in this same write.
    const inserted = await db
      .prepare(`INSERT INTO versions (id, font_id, owner, label, doc, preview, auto, created_at)
                SELECT ?, id, owner, ?, ?, ?, ?, ? FROM fonts WHERE id = ? AND owner = ? RETURNING id`)
      .bind(vid, label, doc, preview, auto ? 1 : 0, now, id, owner)
      .first<Pick<VersionRow, "id">>();
    if (!inserted) throw new HttpError(404, "Font not found");
    return json({ id: vid, label, preview, auto, createdAt: now }, 201);
  },

  async "GET /versions/:id"({ db, owner, id }) {
    const row = await db
      .prepare("SELECT id, label, preview, auto, created_at AS createdAt, doc FROM versions WHERE id = ? AND owner = ?")
      .bind(id, owner)
      .first<VersionRow & { doc: string }>();
    if (!row) throw new HttpError(404, "Version not found");
    return json({ ...row, auto: !!row.auto, doc: JSON.parse(row.doc) });
  },

  async "PATCH /versions/:id"({ request, db, owner, id }) {
    const { label } = await readBody(request);
    const result = await db.prepare("UPDATE versions SET label = ?, auto = 0 WHERE id = ? AND owner = ?")
      .bind(cleanName(label, "Version"), id, owner)
      .run();
    if (!result.meta.changes) throw new HttpError(404, "Version not found");
    return json({ ok: true });
  },

  async "DELETE /versions/:id"({ db, owner, id }) {
    const result = await db.prepare("DELETE FROM versions WHERE id = ? AND owner = ?").bind(id, owner).run();
    if (!result.meta.changes) throw new HttpError(404, "Version not found");
    return json({ ok: true });
  },
};

function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((byte) => "abcdefghijklmnopqrstuvwxyz0123456789"[byte % 36]).join("");
}
