import { getAuth, type AuthEnv } from "./auth";
import { fontListTag, revalidateFontJson } from "./utils/font-cache";

type Env = AuthEnv;

// D1 rows top out at about 2 MB; keep the document and its preview below that
const MAX_BODY = 1_900_000;

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
}

async function readBody<T>(req: Request): Promise<T> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_BODY) throw new HttpError(413, "Font is too large to save");
  const text = await req.text();
  if (text.length > MAX_BODY) throw new HttpError(413, "Font is too large to save");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new HttpError(400, "Invalid JSON");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new HttpError(400, "Expected a JSON object");
  return data as T;
}

interface SaveBody {
  name?: string;
  doc?: unknown;
  preview?: string | null;
  glyphCount?: number;
  label?: string;
  auto?: boolean;
  /** the updatedAt this save was based on; a newer copy on the server means someone else saved in between */
  baseUpdatedAt?: number;
}

function cleanName(name: unknown, fallback = "Untitled") {
  return typeof name === "string" && name.trim() ? name.trim().slice(0, 80) : fallback;
}

function cleanPreview(p: unknown) {
  return typeof p === "string" ? p.slice(0, 200_000) : null;
}

type FontRow = { id: string; name: string; preview: string | null; glyph_count: number; created_at: number; updated_at: number; doc?: string };
type VersionRow = { id: string; label: string; preview: string | null; auto: number; created_at: number; doc?: string };

const fontSummary = (r: FontRow) => ({
  id: r.id,
  name: r.name,
  preview: r.preview,
  glyphCount: r.glyph_count,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});
const versionSummary = (r: VersionRow) => ({ id: r.id, label: r.label, preview: r.preview, auto: !!r.auto, createdAt: r.created_at });

async function handleApi(req: Request, env: Env, url: URL): Promise<Response> {
  const auth = getAuth(env, url.origin);
  if (url.pathname.startsWith("/api/auth/")) return auth.handler(req);

  // read the session from the database every time, so a sign-out elsewhere takes effect at once
  const session = await auth.api.getSession({ headers: req.headers, query: { disableCookieCache: true } });
  if (!session) throw new HttpError(401, "Sign in to continue");
  const owner = session.user.id;
  const parts = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);
  const method = req.method;
  const db = env.DB;

  // /api/fonts
  if (parts[0] === "fonts" && parts.length === 1) {
    if (method === "GET") {
      const { results } = await db
        .prepare("SELECT id, name, preview, glyph_count, created_at, updated_at FROM fonts WHERE owner = ? ORDER BY updated_at DESC, rowid LIMIT 200")
        .bind(owner)
        .all<FontRow>();
      const tag = await fontListTag(owner, results);
      return revalidateFontJson(req, tag, () => results.map(fontSummary));
    }
    if (method === "POST") {
      const body = await readBody<SaveBody>(req);
      if (!body.doc || typeof body.doc !== "object") throw new HttpError(400, "doc is required");
      const id = newId();
      const now = Date.now();
      const name = cleanName(body.name);
      const preview = cleanPreview(body.preview);
      const glyphCount = Number(body.glyphCount) || 0;
      await db
        .prepare("INSERT INTO fonts (id, owner, name, doc, preview, glyph_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(id, owner, name, JSON.stringify(body.doc), preview, glyphCount, now, now)
        .run();
      return json({ id, name, preview, glyphCount, createdAt: now, updatedAt: now }, 201);
    }
  }

  // /api/fonts/:id
  if (parts[0] === "fonts" && parts.length === 2) {
    const id = parts[1];
    if (method === "GET") {
      const row = await db.prepare("SELECT id, name, doc, preview, glyph_count, created_at, updated_at FROM fonts WHERE id = ? AND owner = ?")
        .bind(id, owner)
        .first<FontRow>();
      if (!row) throw new HttpError(404, "Font not found");
      const tag = `"font-v1-${row.id}-${row.created_at}-${row.updated_at}"`;
      return revalidateFontJson(req, tag, () => ({ ...fontSummary(row), doc: JSON.parse(row.doc!) }));
    }
    if (method === "PUT") {
      const body = await readBody<SaveBody>(req);
      if (!body.doc || typeof body.doc !== "object") throw new HttpError(400, "doc is required");
      const base = typeof body.baseUpdatedAt === "number" ? body.baseUpdatedAt : null;
      // never go backwards in time, even if two saves land in the same millisecond
      const saved = await db
        .prepare(
          `UPDATE fonts SET name = ?, doc = ?, preview = ?, glyph_count = ?, updated_at = max(?, updated_at + 1)
           WHERE id = ? AND owner = ?${base === null ? "" : " AND updated_at = ?"} RETURNING updated_at`,
        )
        .bind(cleanName(body.name), JSON.stringify(body.doc), cleanPreview(body.preview), Number(body.glyphCount) || 0, Date.now(), id, owner, ...(base === null ? [] : [base]))
        .first<{ updated_at: number }>();
      if (saved) return json({ ok: true, updatedAt: saved.updated_at });
      if (base === null) throw new HttpError(404, "Font not found");
      const cur = await db.prepare("SELECT updated_at FROM fonts WHERE id = ? AND owner = ?").bind(id, owner).first<{ updated_at: number }>();
      if (!cur) throw new HttpError(404, "Font not found");
      return json({ error: "This font was changed somewhere else", updatedAt: cur.updated_at }, 409);
    }
    if (method === "DELETE") {
      const res = await db.prepare("DELETE FROM fonts WHERE id = ? AND owner = ?").bind(id, owner).run();
      if (!res.meta.changes) throw new HttpError(404, "Font not found");
      return json({ ok: true });
    }
  }

  // /api/fonts/:id/versions
  if (parts[0] === "fonts" && parts[2] === "versions" && parts.length === 3) {
    const id = parts[1];
    if (method === "GET") {
      // A left join distinguishes an owned font with no history from a missing font.
      const { results } = await db
        .prepare(`SELECT v.id, v.label, v.preview, v.auto, v.created_at
                  FROM fonts f LEFT JOIN versions v ON v.font_id = f.id AND v.owner = f.owner
                  WHERE f.id = ? AND f.owner = ? ORDER BY v.created_at DESC LIMIT 300`)
        .bind(id, owner)
        .all<VersionRow | { id: null }>();
      if (!results.length) throw new HttpError(404, "Font not found");
      return json(results.filter((row) => row.id !== null).map(versionSummary));
    }
    if (method === "POST") {
      const body = await readBody<SaveBody>(req);
      if (!body.doc || typeof body.doc !== "object") throw new HttpError(400, "doc is required");
      const vid = newId();
      const now = Date.now();
      const label = cleanName(body.label, body.auto ? "Autosave" : "Version");
      const preview = cleanPreview(body.preview);
      // An insert trigger keeps the newest 60 automatic snapshots in this same write.
      const inserted = await db
        .prepare(`INSERT INTO versions (id, font_id, owner, label, doc, preview, auto, created_at)
                  SELECT ?, id, owner, ?, ?, ?, ?, ? FROM fonts WHERE id = ? AND owner = ? RETURNING id`)
        .bind(vid, label, JSON.stringify(body.doc), preview, body.auto ? 1 : 0, now, id, owner)
        .first<{ id: string }>();
      if (!inserted) throw new HttpError(404, "Font not found");
      return json({ id: vid, label, preview, auto: !!body.auto, createdAt: now }, 201);
    }
  }

  // /api/versions/:vid
  if (parts[0] === "versions" && parts.length === 2) {
    const vid = parts[1];
    if (method === "GET") {
      const row = await db.prepare("SELECT id, label, doc, preview, auto, created_at FROM versions WHERE id = ? AND owner = ?").bind(vid, owner).first<VersionRow>();
      if (!row) throw new HttpError(404, "Version not found");
      return json({ ...versionSummary(row), doc: JSON.parse(row.doc!) });
    }
    if (method === "PATCH") {
      const body = await readBody<SaveBody>(req);
      const res = await db.prepare("UPDATE versions SET label = ?, auto = 0 WHERE id = ? AND owner = ?").bind(cleanName(body.label, "Version"), vid, owner).run();
      if (!res.meta.changes) throw new HttpError(404, "Version not found");
      return json({ ok: true });
    }
    if (method === "DELETE") {
      const res = await db.prepare("DELETE FROM versions WHERE id = ? AND owner = ?").bind(vid, owner).run();
      if (!res.meta.changes) throw new HttpError(404, "Version not found");
      return json({ ok: true });
    }
  }

  throw new HttpError(404, "Not found");
}

async function respond(req: Request, env: Env, url: URL) {
  try {
    return await handleApi(req, env, url);
  } catch (err) {
    if (err instanceof HttpError) return json({ error: err.message }, err.status);
    console.error(err);
    return json({ error: "Something went wrong on the server" }, 500);
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
    if (import.meta.env.DEV && url.hostname === "localhost") {
      const { timedDatabase, withDbTiming } = await import("./utils/db-timing");
      const local = { ...env, DB: timedDatabase(env.DB) };
      if (req.headers.get("x-db-timing") === "1") return withDbTiming(() => respond(req, local, url));
      return respond(req, local, url);
    }
    return respond(req, env, url);
  },
} satisfies ExportedHandler<Env>;
