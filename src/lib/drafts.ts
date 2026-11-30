import { session } from "./auth";

/** unsynced changes kept on this device, filed under the account that made them; none without an account */
export const draftKey = (id: string) => {
  const user = session().data?.user.id;
  return user ? `create:draft:${user}:${id}` : null;
};
export const forgetDraft = (id: string) => {
  const key = draftKey(id);
  if (key) localStorage.removeItem(key);
};
/** Drops this account's drafts for fonts that no longer exist (deleted, maybe on another device). */
export function pruneDrafts(existing: string[]) {
  const user = session().data?.user.id;
  if (!user) return;
  const keep = new Set(existing);
  const prefix = `create:draft:${user}:`;
  for (const k of Object.keys(localStorage)) {
    if (k.startsWith(prefix) && !keep.has(k.slice(prefix.length))) localStorage.removeItem(k);
  }
}
