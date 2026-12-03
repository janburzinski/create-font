import type { FontDoc } from "../types/font";
import type { Draft } from "../types/ui";

const prefix = (accountId: string) => `create:draft:${accountId}:`;

export function readDraft(accountId: string, id: string): Draft | null {
  try {
    const raw = localStorage.getItem(prefix(accountId) + id);
    if (!raw) return null;
    const draft: unknown = JSON.parse(raw);
    if (!draft || typeof draft !== "object" || !("doc" in draft)) return null;
    return { doc: draft.doc, base: "base" in draft && typeof draft.base === "number" ? draft.base : undefined };
  } catch {
    return null;
  }
}

export function writeDraft(accountId: string, id: string, doc: FontDoc, base?: number) {
  try {
    localStorage.setItem(prefix(accountId) + id, JSON.stringify({ at: Date.now(), base, doc }));
  } catch {
    // Storage may be full or disabled; saving to the server is still possible.
  }
}

export function forgetDraft(accountId: string, id: string) {
  localStorage.removeItem(prefix(accountId) + id);
}

/** Drops this account's drafts for fonts that no longer exist. */
export function pruneDrafts(accountId: string, existing: string[]) {
  const keep = new Set(existing);
  const namespace = prefix(accountId);
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(namespace) && !keep.has(key.slice(namespace.length))) localStorage.removeItem(key);
  }
}
