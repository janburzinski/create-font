import { session } from "./auth";
import { createSignal } from "solid-js";
import type { FontDoc, Glyph, GlyphPath, Metrics, Params, VersionSummary } from "../types/font";
import type { SaveState } from "../types/ui";
import { api, ApiError } from "./api";
import { CHARSET } from "../constants/charset";
import { materialize } from "./compile";
import { customGlyph, normalizeDoc, payloadOf, rememberFontMetadata, templateGlyph } from "./doc";
import { prepareLiveFont } from "./live-font";
import { hasTemplate } from "./template";
import { fitToGuides, handwrittenChars } from "./fit-guides";
import { play } from "./sound";

// ---- toasts -----------------------------------------------------------------

export interface Toast {
  id: number;
  text: string;
  tone: "info" | "error";
  action?: { label: string; run: () => void };
}
const [toasts, setToasts] = createSignal<Toast[]>([]);
let toastId = 0;
export { toasts };
export function toast(text: string, tone: Toast["tone"] = "info", action?: Toast["action"]) {
  const id = ++toastId;
  if (tone === "error") play("error");
  setToasts((t) => [...t.slice(-2), { id, text, tone, action }]);
  setTimeout(() => dismissToast(id), tone === "error" ? 7000 : 4000);
}
export function dismissToast(id: number) {
  setToasts((t) => t.filter((x) => x.id !== id));
}

// ---- document & history -------------------------------------------------------

const [doc, setDoc] = createSignal<FontDoc | null>(null);
const [fontId, setFontId] = createSignal<string | null>(null);
const [saveState, setSaveState] = createSignal<SaveState>("idle");
const [savedAt, setSavedAt] = createSignal<number | null>(null);
const [historyTick, setHistoryTick] = createSignal(0);
const [liveFamily, setLiveFamily] = createSignal<string | null>(null);
const [versions, setVersions] = createSignal<VersionSummary[]>([]);
const [loading, setLoading] = createSignal(false);
const [loadError, setLoadError] = createSignal<string | null>(null);

export { doc, fontId, saveState, savedAt, liveFamily, versions, loading, loadError };

let past: FontDoc[] = [];
let future: FontDoc[] = [];
let transientBase: FontDoc | null = null;
const MAX_HISTORY = 200;

export const canUndo = () => (historyTick(), past.length > 0 || transientBase !== null);
export const canRedo = () => (historyTick(), future.length > 0);

function pushPast(d: FontDoc) {
  past.push(d);
  if (past.length > MAX_HISTORY) past = past.slice(-MAX_HISTORY);
  future = [];
}

export interface MutateOpts {
  /** keep the change out of history until commit() (sliders, drags) */
  transient?: boolean;
}

export function mutate(fn: (d: FontDoc) => FontDoc, opts: MutateOpts = {}) {
  const cur = doc();
  if (!cur) return;
  const next = fn(cur);
  if (next === cur) return;
  if (opts.transient) {
    if (!transientBase) transientBase = cur;
  } else if (transientBase) {
    pushPast(transientBase);
    transientBase = null;
  } else pushPast(cur);
  setDoc(next);
  setHistoryTick((t) => t + 1);
  markDirty();
}

/** Ends a transient change (pointer up), making it one undo step. */
export function commit() {
  if (!transientBase) return;
  if (transientBase !== doc()) pushPast(transientBase);
  transientBase = null;
  setHistoryTick((t) => t + 1);
}

export function undo() {
  commit();
  const prev = past.pop();
  const cur = doc();
  if (!prev || !cur) return;
  future.push(cur);
  play("undo");
  setDoc(prev);
  setHistoryTick((t) => t + 1);
  markDirty();
}

export function redo() {
  const next = future.pop();
  const cur = doc();
  if (!next || !cur) return;
  past.push(cur);
  play("undo");
  setDoc(next);
  setHistoryTick((t) => t + 1);
  markDirty();
}

// ---- edit helpers ---------------------------------------------------------------

export function setParam<K extends keyof Params>(key: K, value: Params[K], opts?: MutateOpts) {
  mutate((d) => (d.params[key] === value ? d : { ...d, params: { ...d.params, [key]: value } }), opts);
}

export function setParams(patch: Partial<Params>, opts?: MutateOpts) {
  mutate((d) => ({ ...d, params: { ...d.params, ...patch } }), opts);
}

export function setMetric<K extends keyof Metrics>(key: K, value: Metrics[K], opts?: MutateOpts) {
  mutate((d) => (d.metrics[key] === value ? d : { ...d, metrics: { ...d.metrics, [key]: value } }), opts);
}

export function setName(name: string) {
  mutate((d) => (d.name === name ? d : { ...d, name }));
}

export function setSample(sample: string) {
  mutate((d) => (d.sample === sample ? d : { ...d, sample }), { transient: true });
  commit();
}

export function setGlyph(char: string, g: Glyph | undefined, opts?: MutateOpts) {
  mutate((d) => {
    const glyphs = { ...d.glyphs };
    if (g) glyphs[char] = g;
    else delete glyphs[char];
    return { ...d, glyphs };
  }, opts);
}

/** Edits the paths of a glyph, detaching it from its template first. */
export function editPaths(char: string, fn: (paths: GlyphPath[]) => GlyphPath[], source: Glyph["source"] = "edit", opts?: MutateOpts) {
  mutate((d) => {
    const g = d.glyphs[char];
    const base = !g ? [] : g.mode === "template" ? materialize(d, char) : g.paths;
    const paths = fn(base);
    const keepSource = g && g.mode === "custom" && g.source === "hand" && source === "edit" ? "hand" : source;
    return { ...d, glyphs: { ...d.glyphs, [char]: customGlyph(paths, keepSource, g) } };
  }, opts);
}

/** Sizes letters to the guide lines in one undoable step. */
export function fitGlyphs(chars: string[] | "hand") {
  const d = doc();
  if (!d) return;
  const list = chars === "hand" ? handwrittenChars(d).filter((c) => d.glyphs[c].source === "hand") : chars;
  const res = fitToGuides(d, list);
  if (!res.fitted.length) {
    toast(chars === "hand" ? "No handwritten letters to fit yet." : "This letter has nothing to fit.");
    return;
  }
  mutate(() => res.doc);
  play("success");
  toast(res.fitted.length === 1 ? `Fitted “${res.fitted[0]}” to the lines` : `Fitted ${res.fitted.length} letters to the lines`, "info", { label: "Undo", run: undo });
}

export function resetGlyph(char: string) {
  if (hasTemplate(char)) setGlyph(char, { ...templateGlyph(), lsb: doc()?.glyphs[char]?.lsb ?? 0, rsb: doc()?.glyphs[char]?.rsb ?? 0 });
  else setGlyph(char, undefined);
}

export function clearGlyph(char: string) {
  const g = doc()?.glyphs[char];
  setGlyph(char, customGlyph([], "hand", g));
}

// ---- persistence ---------------------------------------------------------------

/** unsynced changes kept on this device, filed under the account that made them; none without an account */
const DRAFT = (id: string) => {
  const user = session().data?.user.id;
  return user ? `create:draft:${user}:${id}` : null;
};
export const forgetDraft = (id: string) => {
  const key = DRAFT(id);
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
interface Draft {
  at: number;
  /** the server copy these changes were made on top of */
  base?: number;
  doc: unknown;
}
/** the server's updatedAt for the copy we're editing on top of */
let baseAt: number | undefined;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let draftTimer: ReturnType<typeof setTimeout> | undefined;
let faceTimer: ReturnType<typeof setTimeout> | undefined;
let saving = false;
let saveAgain = false;
let lastSnapshotAt = Date.now();
let editsSinceSnapshot = 0;
const SNAPSHOT_EVERY = 10 * 60 * 1000;

export { glyphCount, payloadOf } from "./doc";

function markDirty() {
  const id = fontId();
  if (!id) return;
  editsSinceSnapshot++;
  clearTimeout(draftTimer);
  // while another device's newer copy is waiting for a decision, keep edits on this device only
  if (saveState() !== "conflict") {
    setSaveState("dirty");
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSave, 1200);
  }
  draftTimer = setTimeout(() => writeDraft(id), 300);
  clearTimeout(faceTimer);
  faceTimer = setTimeout(refreshFace, 350);
}

/** Keeps a copy on this device until the server has it. */
function writeDraft(id: string) {
  // a timer that fires after switching fonts must not file one font under another
  if (fontId() !== id) return;
  const d = doc();
  const key = DRAFT(id);
  if (!d || !key) return;
  try {
    localStorage.setItem(key, JSON.stringify({ at: Date.now(), base: baseAt, doc: d } satisfies Draft));
  } catch {
    /* storage full: the server copy is still there */
  }
}

/** Before leaving a font, make sure unsaved work is on disk and saved if possible. */
async function settleCurrent() {
  const id = fontId();
  if (!id) return;
  clearTimeout(draftTimer);
  if (saveState() !== "saved" && saveState() !== "idle") writeDraft(id);
  if (saveState() === "conflict") return;
  await flushSave();
  clearTimeout(saveTimer);
  clearTimeout(faceTimer);
}

let faceCounter = 0;
let currentFace: FontFace | null = null;
let buildingFace = false;
let pendingFace: FontDoc | null = null;

function clearFace() {
  pendingFace = null;
  if (currentFace) document.fonts.delete(currentFace);
  currentFace = null;
  setLiveFamily(null);
}

async function refreshFace() {
  const d = doc();
  if (!d) return;
  if (buildingFace) {
    pendingFace = d;
    return;
  }
  buildingFace = true;
  const family = `create-live-${++faceCounter}`;
  try {
    const { buffer, metadata } = await prepareLiveFont({ doc: d, family });
    rememberFontMetadata(d, metadata);
    if (doc() !== d) return;
    const face = await new FontFace(family, buffer).load();
    if (doc() !== d) return;
    document.fonts.add(face);
    const old = currentFace;
    currentFace = face;
    setLiveFamily(family);
    if (old) document.fonts.delete(old);
  } catch (err) {
    console.warn("font build failed", err);
  } finally {
    buildingFace = false;
    const next = pendingFace;
    pendingFace = null;
    if (next && next !== d && next === doc()) void refreshFace();
  }
}

export async function flushSave(): Promise<boolean> {
  const id = fontId();
  const d = doc();
  if (!id || !d) return true;
  clearTimeout(saveTimer);
  if (saving) {
    saveAgain = true;
    return false;
  }
  if (saveState() !== "dirty" && saveState() !== "error" && saveState() !== "offline") return true;
  saving = true;
  setSaveState("saving");
  try {
    const res = await api.saveFont(id, { ...payloadOf(d), baseUpdatedAt: baseAt });
    if (fontId() !== id) return true;
    baseAt = res.updatedAt;
    setSavedAt(res.updatedAt);
    setSaveState(doc() === d ? "saved" : "dirty");
    if (doc() === d) forgetDraft(id);
    if (Date.now() - lastSnapshotAt > SNAPSHOT_EVERY && editsSinceSnapshot > 0) void snapshot("Autosave", true);
    return true;
  } catch (err) {
    const status = err instanceof ApiError ? err.status : 500;
    if (status === 409) {
      writeDraft(id);
      setSaveState("conflict");
      return false;
    }
    setSaveState(status === 0 ? "offline" : "error");
    if (status === 413) toast("This font is too big to save online. It stays on this device.", "error");
    // offline and server hiccups retry; a font that's gone or a refused key does not
    if (status === 0 || status >= 500) saveTimer = setTimeout(flushSave, 6000);
    return false;
  } finally {
    saving = false;
    if (saveAgain) {
      saveAgain = false;
      if (saveState() === "dirty") void flushSave();
    }
  }
}

window.addEventListener("online", () => {
  if (saveState() === "offline" || saveState() === "error") void flushSave();
});
window.addEventListener("beforeunload", (e) => {
  if (saveState() === "dirty" || saveState() === "saving" || saveState() === "offline" || saveState() === "error") {
    e.preventDefault();
  }
});

function resetHistory() {
  past = [];
  future = [];
  transientBase = null;
  setHistoryTick((t) => t + 1);
}

export async function openFont(id: string) {
  if (fontId() === id && doc()) return;
  if (fontId() && fontId() !== id) await settleCurrent();
  setLoading(true);
  setLoadError(null);
  setFontId(id);
  setDoc(null);
  clearFace();
  setVersions([]);
  resetHistory();
  baseAt = undefined;
  let draft: Draft | null = null;
  const key = DRAFT(id);
  try {
    const raw = key && localStorage.getItem(key);
    if (raw) draft = JSON.parse(raw);
  } catch {
    draft = null;
  }
  try {
    const rec = await api.getFont(id);
    if (fontId() !== id) return;
    baseAt = rec.updatedAt;
    setSavedAt(rec.updatedAt);
    if (draft && draft.base === rec.updatedAt) {
      // nothing was saved since these changes were made: pick up where this device left off
      setDoc(normalizeDoc(draft.doc));
      setSaveState("dirty");
      toast("Recovered changes that hadn't synced yet.");
      void flushSave();
    } else {
      setDoc(normalizeDoc(rec.doc));
      setSaveState("saved");
      if (draft) {
        // the font was saved somewhere else after these changes: show the saved one, offer the other
        const kept = draft;
        toast("This device has older unsynced changes to this font.", "info", {
          label: "Use them",
          run: () => {
            if (fontId() !== id) return;
            mutate(() => normalizeDoc(kept.doc));
          },
        });
        forgetDraft(id);
      }
    }
    lastSnapshotAt = Date.now();
    editsSinceSnapshot = 0;
    void refreshFace();
    void loadVersions();
  } catch (err) {
    if (fontId() !== id) return;
    if (err instanceof ApiError && err.status === 404) {
      // deleted, possibly on another device: a leftover copy here can't be saved anywhere
      forgetDraft(id);
      setLoadError("This font doesn't exist anymore.");
      setFontId(null);
    } else if (draft) {
      baseAt = draft.base;
      setDoc(normalizeDoc(draft.doc));
      setSaveState("offline");
      toast("Opened the copy saved on this device.");
      void refreshFace();
    } else {
      setLoadError(err instanceof Error ? err.message : "Could not open this font");
      setFontId(null);
    }
  } finally {
    setLoading(false);
  }
}

export async function closeFont() {
  await settleCurrent();
  dropFont();
}

/** Lets go of the open font right away, without saving: for when the account changes. */
export function dropFont() {
  clearTimeout(saveTimer);
  clearTimeout(draftTimer);
  clearTimeout(faceTimer);
  baseAt = undefined;
  setFontId(null);
  setDoc(null);
  clearFace();
  setVersions([]);
  resetHistory();
  setSaveState("idle");
}

/** After a conflict: throw away this device's changes and load what was saved elsewhere. */
export async function takeServerCopy() {
  const id = fontId();
  if (!id) return;
  try {
    const rec = await api.getFont(id);
    if (fontId() !== id) return;
    baseAt = rec.updatedAt;
    setSavedAt(rec.updatedAt);
    forgetDraft(id);
    resetHistory();
    setDoc(normalizeDoc(rec.doc));
    setSaveState("saved");
    void refreshFace();
    void loadVersions();
  } catch (err) {
    toast(err instanceof Error ? err.message : "Could not load the latest copy", "error");
  }
}

/** After a conflict: save this device's version over the one saved elsewhere (it stays in History). */
export async function keepLocalCopy() {
  const id = fontId();
  if (!id) return;
  try {
    const rec = await api.getFont(id);
    if (fontId() !== id) return;
    await api.createVersion(id, { ...payloadOf(normalizeDoc(rec.doc)), label: "From another device" });
    baseAt = rec.updatedAt;
    setSaveState("dirty");
    await flushSave();
    void loadVersions();
  } catch (err) {
    toast(err instanceof Error ? err.message : "Could not save your copy", "error");
  }
}

export async function loadVersions() {
  const id = fontId();
  if (!id) return;
  try {
    const list = await api.listVersions(id);
    if (fontId() === id) setVersions(list);
  } catch {
    /* history stays as it was */
  }
}

export async function snapshot(label: string, auto = false) {
  const id = fontId();
  const d = doc();
  if (!id || !d) return;
  try {
    const v = await api.createVersion(id, { ...payloadOf(d), label, auto });
    lastSnapshotAt = Date.now();
    editsSinceSnapshot = 0;
    setVersions((list) => [v, ...list]);
    if (!auto) {
      play("success");
      toast(`Saved version “${v.label}”`);
    }
  } catch (err) {
    if (!auto) toast(err instanceof Error ? err.message : "Could not save the version", "error");
  }
}

export async function restoreVersion(v: VersionSummary) {
  const id = fontId();
  if (!id) return;
  try {
    const full = await api.getVersion(v.id);
    await snapshot(`Before restoring “${v.label}”`, true);
    mutate(() => normalizeDoc(full.doc));
    toast(`Restored “${v.label}”. Undo brings back what you had.`, "info", { label: "Undo", run: undo });
  } catch (err) {
    toast(err instanceof Error ? err.message : "Could not restore that version", "error");
  }
}

export async function removeVersion(v: VersionSummary) {
  try {
    await api.deleteVersion(v.id);
    setVersions((l) => l.filter((x) => x.id !== v.id));
  } catch (err) {
    toast(err instanceof Error ? err.message : "Could not delete the version", "error");
  }
}

export async function renameVersion(v: VersionSummary, label: string) {
  try {
    await api.renameVersion(v.id, label);
    setVersions((l) => l.map((x) => (x.id === v.id ? { ...x, label, auto: false } : x)));
  } catch (err) {
    toast(err instanceof Error ? err.message : "Could not rename the version", "error");
  }
}

/** Characters this font can show, in charset order. */
export function availableChars(d: FontDoc) {
  return CHARSET.filter((c) => d.glyphs[c]);
}
