import type { AgentChange, AgentState } from "../types/mcp";

/** An agent's first change to a font after this long saves a version from before it. */
const CHECKPOINT_GAP = 20 * 60 * 1000;
/** Changes made without the editor are mentioned to tabs for this long. */
const MENTION_FOR = 14 * 24 * 60 * 60 * 1000;

/** The account's LiveLink keeps these in its own SQLite storage. */
export function initAgentTables(sql: SqlStorage) {
  sql.exec("CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  sql.exec("CREATE TABLE IF NOT EXISTS steps (seq INTEGER PRIMARY KEY AUTOINCREMENT, font TEXT NOT NULL, before TEXT NOT NULL, after TEXT NOT NULL, rev INTEGER NOT NULL, undone INTEGER NOT NULL DEFAULT 0)");
  sql.exec("CREATE TABLE IF NOT EXISTS changes (font TEXT PRIMARY KEY, name TEXT NOT NULL, by TEXT NOT NULL, at INTEGER NOT NULL, count INTEGER NOT NULL)");
}

/** What an agent's calls on the saved fonts remember: the current font, undo steps, checkpoints, changes. */
export function agentState(sql: SqlStorage, broadcast: (message: string) => void): AgentState {
  const get = (key: string) => sql.exec<{ value: string }>("SELECT value FROM kv WHERE key = ?", key).toArray()[0]?.value ?? null;
  const set = (key: string, value: string) => { sql.exec("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, value); };
  return {
    current: () => get("current"),
    setCurrent: (id) => set("current", id),
    checkpointDue: (font) => Date.now() - Number(get(`checkpoint:${font}`) ?? 0) > CHECKPOINT_GAP,
    checkpointed: (font) => set(`checkpoint:${font}`, String(Date.now())),
    pushStep: (font, before, after, rev, keep) => {
      // a new change ends what redo could bring back
      sql.exec("DELETE FROM steps WHERE font = ? AND undone = 1", font);
      sql.exec("INSERT INTO steps (font, before, after, rev) VALUES (?, ?, ?, ?)", font, before, after, rev);
      sql.exec("DELETE FROM steps WHERE font = ? AND seq NOT IN (SELECT seq FROM steps WHERE font = ? ORDER BY seq DESC LIMIT ?)", font, font, keep);
    },
    nextStep: (font, direction) => {
      const row = direction === "undo"
        ? sql.exec<{ seq: number; doc: string; rev: number }>("SELECT seq, before AS doc, rev FROM steps WHERE font = ? AND undone = 0 ORDER BY seq DESC LIMIT 1", font).toArray()[0]
        : sql.exec<{ seq: number; doc: string; rev: number }>("SELECT seq, after AS doc, rev FROM steps WHERE font = ? AND undone = 1 ORDER BY seq ASC LIMIT 1", font).toArray()[0];
      return row ? { seq: row.seq, doc: row.doc, rev: row.rev } : null;
    },
    // The font is now at rev. After an undo that's where redo of this step, and undo of the step before
    // it, must find it; after a redo, where undo of this step and redo of the next one must.
    moveStep: (font, seq, direction, rev) => {
      sql.exec("UPDATE steps SET undone = ?, rev = ? WHERE seq = ?", direction === "undo" ? 1 : 0, rev, seq);
      if (direction === "undo") sql.exec("UPDATE steps SET rev = ? WHERE seq = (SELECT max(seq) FROM steps WHERE font = ? AND undone = 0 AND seq < ?)", rev, font, seq);
      else sql.exec("UPDATE steps SET rev = ? WHERE seq = (SELECT min(seq) FROM steps WHERE font = ? AND undone = 1 AND seq > ?)", rev, font, seq);
    },
    changed: (font, name, by) => {
      const at = Date.now();
      sql.exec(`INSERT INTO changes (font, name, by, at, count) VALUES (?, ?, ?, ?, 1)
                ON CONFLICT(font) DO UPDATE SET name = excluded.name, by = excluded.by, at = excluded.at, count = changes.count + 1`, font, name, by, at);
      broadcast(JSON.stringify({ type: "agent-changes", changes: [{ font, name, by, at }] }));
    },
  };
}

/** The fonts agents changed without the editor lately, for a tab that just connected. */
export function recentChanges(sql: SqlStorage): AgentChange[] {
  return sql.exec<AgentChange>("SELECT font, name, by, at, count FROM changes WHERE at > ? ORDER BY at DESC LIMIT 20", Date.now() - MENTION_FOR).toArray();
}
