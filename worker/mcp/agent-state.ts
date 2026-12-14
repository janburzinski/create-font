import type { AgentChange, AgentState } from "../types/mcp";

/** An agent's first change to a font after this long saves a version from before it. */
const CHECKPOINT_GAP = 20 * 60 * 1000;
/** Changes made without the editor are mentioned to tabs for this long. */
const MENTION_FOR = 14 * 24 * 60 * 60 * 1000;

/** The account's LiveLink keeps these in its own SQLite storage. */
export function initAgentTables(sql: SqlStorage) {
  sql.exec("CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  // chained: the font was exactly at this step's starting point when it ran (no edit from elsewhere in between)
  sql.exec(`CREATE TABLE IF NOT EXISTS agent_steps (seq INTEGER PRIMARY KEY AUTOINCREMENT, client TEXT NOT NULL, font TEXT NOT NULL,
    before TEXT NOT NULL, after TEXT NOT NULL, rev INTEGER NOT NULL, chained INTEGER NOT NULL, undone INTEGER NOT NULL DEFAULT 0)`);
  sql.exec("CREATE TABLE IF NOT EXISTS changes (font TEXT PRIMARY KEY, name TEXT NOT NULL, by TEXT NOT NULL, at INTEGER NOT NULL, count INTEGER NOT NULL)");
}

/** The font a tab has open; agents without their own choice carry on with it. */
export function setTabFont(sql: SqlStorage, id: string) {
  sql.exec("INSERT INTO kv (key, value) VALUES ('tab-font', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify({ id, at: Date.now() }));
}

/**
 * What one agent's calls on the saved fonts remember: its current font, its undo steps and
 * checkpoints. Several apps on one account each keep their own; changes are told to every tab.
 */
export function agentState(sql: SqlStorage, client: string, broadcast: (message: string) => void): AgentState {
  const get = (key: string) => sql.exec<{ value: string }>("SELECT value FROM kv WHERE key = ?", key).toArray()[0]?.value ?? null;
  const set = (key: string, value: string) => { sql.exec("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, value); };
  const picked = (key: string) => { try { return JSON.parse(get(key) ?? "null") as { id: string; at: number } | null; } catch { return null; } };
  return {
    // the agent's own last font, unless the user opened another one in a tab since
    current: () => {
      const own = picked(`current:${client}`), tab = picked("tab-font");
      return (own && (!tab || own.at >= tab.at) ? own : tab)?.id ?? null;
    },
    setCurrent: (id) => set(`current:${client}`, JSON.stringify({ id, at: Date.now() })),
    checkpointDue: (font) => Date.now() - Number(get(`checkpoint:${client}:${font}`) ?? 0) > CHECKPOINT_GAP,
    checkpointed: (font) => set(`checkpoint:${client}:${font}`, String(Date.now())),
    pushStep: (font, before, after, revBefore, revAfter, keep) => {
      // a new change ends what redo could bring back
      sql.exec("DELETE FROM agent_steps WHERE client = ? AND font = ? AND undone = 1", client, font);
      const last = sql.exec<{ rev: number }>("SELECT rev FROM agent_steps WHERE client = ? AND font = ? ORDER BY seq DESC LIMIT 1", client, font).toArray()[0];
      sql.exec("INSERT INTO agent_steps (client, font, before, after, rev, chained) VALUES (?, ?, ?, ?, ?, ?)", client, font, before, after, revAfter, last && last.rev === revBefore ? 1 : 0);
      sql.exec("DELETE FROM agent_steps WHERE client = ? AND font = ? AND seq NOT IN (SELECT seq FROM agent_steps WHERE client = ? AND font = ? ORDER BY seq DESC LIMIT ?)", client, font, client, font, keep);
    },
    nextStep: (font, direction) => {
      const row = direction === "undo"
        ? sql.exec<{ seq: number; doc: string; rev: number }>("SELECT seq, before AS doc, rev FROM agent_steps WHERE client = ? AND font = ? AND undone = 0 ORDER BY seq DESC LIMIT 1", client, font).toArray()[0]
        : sql.exec<{ seq: number; doc: string; rev: number }>("SELECT seq, after AS doc, rev FROM agent_steps WHERE client = ? AND font = ? AND undone = 1 ORDER BY seq ASC LIMIT 1", client, font).toArray()[0];
      return row ? { seq: row.seq, doc: row.doc, rev: row.rev } : null;
    },
    // The font is now at rev. Undoing a step that ran right after the one before it leaves the font where
    // that one ended, so it can be undone next; if something else changed the font between them, it
    // can't (rev -1 never matches). Redo links forward the same way.
    moveStep: (font, seq, direction, rev) => {
      const step = sql.exec<{ chained: number }>("SELECT chained FROM agent_steps WHERE seq = ?", seq).toArray()[0];
      sql.exec("UPDATE agent_steps SET undone = ?, rev = ? WHERE seq = ?", direction === "undo" ? 1 : 0, rev, seq);
      if (direction === "undo") {
        sql.exec("UPDATE agent_steps SET rev = ? WHERE seq = (SELECT max(seq) FROM agent_steps WHERE client = ? AND font = ? AND undone = 0 AND seq < ?)", step?.chained ? rev : -1, client, font, seq);
      } else {
        const next = sql.exec<{ seq: number; chained: number }>("SELECT seq, chained FROM agent_steps WHERE client = ? AND font = ? AND undone = 1 AND seq > ? ORDER BY seq ASC LIMIT 1", client, font, seq).toArray()[0];
        if (next) sql.exec("UPDATE agent_steps SET rev = ? WHERE seq = ?", next.chained ? rev : -1, next.seq);
      }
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
