import type { AgentChangeNote } from "../../types/agent";
import { toast } from "../app/toasts";
import { navigate } from "../app/router";
import { setHistoryOpen } from "../app/ui-state";
import * as store from "../data/store";

/**
 * Agents can change fonts while create isn't open (the server runs their tools on the saved fonts).
 * When a tab connects, or while it's open, the server says which fonts; this tells the user once per
 * change, and brings an open font up to date.
 */

const SEEN = "create:agent-changes-seen";

function seen(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(SEEN) ?? "{}") as Record<string, number>; } catch { return {}; }
}

function markSeen(changes: AgentChangeNote[]) {
  const all = seen();
  for (const c of changes) all[c.font] = Math.max(all[c.font] ?? 0, c.at);
  // only recent fonts matter; the server forgets changes after two weeks
  const cutoff = Date.now() - 15 * 24 * 60 * 60 * 1000;
  try { localStorage.setItem(SEEN, JSON.stringify(Object.fromEntries(Object.entries(all).filter(([font, at]) => font === "*" || at > cutoff)))); } catch { /* storage blocked */ }
}

/** Notices are handled one at a time: two arriving together would both reload and both say so. */
let handling: Promise<unknown> = Promise.resolve();
export function noteAgentChanges(changes: AgentChangeNote[]): Promise<void> {
  const run = handling.then(() => handle(changes));
  handling = run.catch(() => undefined);
  return run;
}

async function handle(changes: AgentChangeNote[]) {
  const valid = changes.filter((c) => typeof c.font === "string" && typeof c.at === "number");
  const known = seen();
  // "*": everything up to then counts as seen (a browser can say so for all fonts at once)
  const isFresh = (c: AgentChangeNote) => c.at > Math.max(known[c.font] ?? 0, known["*"] ?? 0);
  const open = store.fontId();
  // the font open here catches up whether or not another tab already told the user
  const here = valid.find((c) => c.font === open);
  // bounded, so one stuck request can't hold up the notices queued behind it
  const result = here ? await Promise.race([store.reloadIfChanged(here.font), new Promise<"failed">((done) => setTimeout(() => done("failed"), 10_000))]) : undefined;
  const fresh = valid.filter((c) => isFresh(c) && !(c === here && result === "failed"));
  if (!fresh.length) return;
  markSeen(fresh);
  if (here && fresh.includes(here) && result !== "deleted") {
    toast(
      result === "reloaded" ? `${here.by} changed this font. You're seeing the new version; the one from before is in History.` : `${here.by} changed this font. The version from before is in History.`,
      "info",
      { label: "History", run: () => setHistoryOpen(true) },
    );
  }
  const elsewhere = fresh.filter((c) => c !== here);
  if (elsewhere.length === 1) {
    const c = elsewhere[0];
    toast(`${c.by} changed “${c.name}” while it wasn't open here.`, "info", { label: "Open", run: () => navigate({ name: "font", id: c.font, view: "design" }) });
  } else if (elsewhere.length > 1) {
    const by = [...new Set(elsewhere.map((c) => c.by))].join(" and ");
    toast(`${by} changed ${elsewhere.length} fonts while they weren't open here: ${elsewhere.slice(0, 3).map((c) => `“${c.name}”`).join(", ")}${elsewhere.length > 3 ? "…" : ""}.`, "info", { label: "Library", run: () => navigate({ name: "library" }) });
  }
}
