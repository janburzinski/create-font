import { track } from "../app/analytics";
import { batch, createSignal } from "solid-js";
import type { FontDoc, FontInfo, Glyph, GlyphPath, Metrics, Params, VersionSummary } from "../../types/font";
import type { MutateOpts, OpenFont, SaveState } from "../../types/ui";
import { api, ApiError } from "./api";
import { materialize } from "../glyphs/compile";
import { cleanInfo, customGlyph, newDoc, normalizeDoc, payloadOf, rememberFontMetadata, templateGlyph } from "../font/doc";
import { forgetDeviceFont, hasDeviceFont, onDeviceFontChange, readDeviceFont, writeDeviceFont } from "./device-font";
import { payloadInBackground, prepareLiveFont } from "../font/live-font";
import { hasTemplate } from "../glyphs/template";
import { fitToGuides, handwrittenChars } from "../glyphs/fit-guides";
import { play } from "../sound/sound";
import { forgetDraft, keepDraft, readDraft, writeDraft } from "./drafts";
import { accountId, authClient } from "./auth";
import { toast } from "../app/toasts";
import { navigate, route } from "../app/router";
import { DEVICE_FONT_ID, DEVICE_OWNER } from "../../constants/device-font";

// ---- document & history -------------------------------------------------------

const [doc, setDoc] = createSignal<FontDoc | null>(null);
const [opened, setOpened] = createSignal<OpenFont | null>(null);
export const fontId = () => opened()?.id ?? null;
const [saveState, setSaveState] = createSignal<SaveState>("idle");
const [historyTick, setHistoryTick] = createSignal(0);
const [liveFamily, setLiveFamily] = createSignal<string | null>(null);
const [versions, setVersions] = createSignal<VersionSummary[]>([]);
const [loadError, setLoadError] = createSignal<string | null>(null);

export { doc, saveState, liveFamily, versions, loadError };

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

export function mutate(fn: (d: FontDoc) => FontDoc, opts: MutateOpts = {}) {
  const cur = doc();
  if (!cur) return;
  const next = fn(cur);
  if (next === cur) return;
  if (opts.transient) transientBase ??= cur;
  else {
    pushPast(transientBase ?? cur);
    transientBase = null;
  }
  changeDoc(next);
}

/** Ends a transient change (pointer up), making it one undo step. */
export function commit() {
  if (!transientBase) return;
  if (transientBase !== doc()) pushPast(transientBase);
  transientBase = null;
  setHistoryTick((t) => t + 1);
}

function moveHistory(from: FontDoc[], to: FontDoc[]) {
  const cur = doc();
  const next = from.pop();
  if (!cur || !next) return;
  to.push(cur);
  play("undo");
  changeDoc(next);
}

export function undo() {
  batch(() => {
    commit();
    moveHistory(past, future);
  });
}

export function redo() {
  moveHistory(future, past);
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

/** Changes font info fields (one undo step); empty values go back to their defaults. */
export function setInfo(patch: Partial<FontInfo>) {
  mutate((d) => {
    const next = cleanInfo({ ...(d.info ?? {}), ...patch });
    if (JSON.stringify(next) === JSON.stringify(d.info ?? null)) return d;
    const { info: _old, ...rest } = d;
    return next ? { ...rest, info: next } : rest;
  });
}

export function setName(name: string) {
  mutate((d) => (d.name === name ? d : { ...d, name }));
}

export function setSample(sample: string) {
  mutate((d) => (d.sample === sample ? d : { ...d, sample }), { transient: true });
  commit();
}

/** A hand adjustment between two kerning classes; 0 removes it. */
export function setKernAdjustment(key: string, value: number, opts?: MutateOpts) {
  mutate((d) => {
    const current = d.kerning?.[key] ?? 0;
    if (current === value) return d;
    const kerning = { ...(d.kerning ?? {}) };
    if (value) kerning[key] = value;
    else delete kerning[key];
    return { ...d, kerning };
  }, opts);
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

// ---- live preview --------------------------------------------------------------

let faceTimer: ReturnType<typeof setTimeout> | undefined;
let faceCounter = 0;
let currentFace: FontFace | null = null;
let buildingFace = false;
let pendingFace: FontDoc | null = null;

function clearFace() {
  clearTimeout(faceTimer);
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

// ---- open document and persistence --------------------------------------------

let requested: OpenFont | null = null;
const SNAPSHOT_EVERY = 10 * 60 * 1000;

/** Who the open document belongs to: the signed-in account, or this browser for the device font. */
const ownerFor = (id: string) => accountId() ?? (id === DEVICE_FONT_ID ? DEVICE_OWNER : null);
const onDevice = (font: OpenFont) => font.accountId === DEVICE_OWNER;
const isOpen = (font: OpenFont) => opened() === font && font.accountId === ownerFor(font.id);
/** The open font lives only in this browser (no account, no history). */
export const isDeviceFont = () => opened()?.accountId === DEVICE_OWNER;
const hasDraft = () => saveState() !== "saved" && saveState() !== "idle";
/** Saving waits for a choice: a conflict, or the font was deleted elsewhere. */
const paused = () => saveState() === "conflict" || saveState() === "deleted";
/** Same contents, name included, however each copy was stored. */
const sameDoc = (a: unknown, b: unknown) => JSON.stringify(normalizeDoc(a)) === JSON.stringify(normalizeDoc(b));

/** Open browser fonts whose copy another tab already moved into an account: they stop writing it. */
const movedAway = new WeakSet<OpenFont>();

function persistDraft(font: OpenFont) {
  const current = doc();
  if (!current || opened() !== font) return;
  if (onDevice(font)) { if (!movedAway.has(font)) writeDeviceFont(current); }
  else writeDraft(font.accountId, font.id, current, font.baseUpdatedAt);
}

function changeDoc(next: FontDoc) {
  const font = opened();
  if (!font || !isOpen(font)) return;
  font.changedSinceSnapshot = true;
  batch(() => {
    setDoc(next);
    setHistoryTick((tick) => tick + 1);
    if (!paused()) {
      setSaveState("dirty");
      scheduleSave(font, 1200);
    }
  });
  clearTimeout(font.draftTimer);
  font.draftTimer = setTimeout(() => persistDraft(font), 300);
  clearTimeout(faceTimer);
  faceTimer = setTimeout(refreshFace, 350);
}

function scheduleSave(font: OpenFont, delay: number) {
  clearTimeout(font.saveTimer);
  font.saveTimer = setTimeout(() => {
    if (isOpen(font)) void flushSave();
  }, delay);
}

export function flushSave(): Promise<boolean> {
  const font = opened();
  if (!font || !isOpen(font)) return Promise.resolve(true);
  clearTimeout(font.saveTimer);
  return font.saving ??= saveChanges(font).finally(() => { font.saving = undefined; });
}

/** Writes a copy; a conflict with exactly this copy means an earlier write landed but its response got lost. */
async function writeCopy(font: OpenFont, current: FontDoc): Promise<number> {
  try {
    return (await api.saveFont(font.id, { ...payloadOf(current), baseUpdatedAt: font.baseUpdatedAt })).updatedAt;
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 409)) throw error;
    const record = await api.getFont(font.id);
    if (sameDoc(record.doc, current)) return record.updatedAt;
    throw error;
  }
}

async function saveChanges(font: OpenFont): Promise<boolean> {
  if (paused()) return false;
  if (!hasDraft()) return true;
  if (onDevice(font)) return saveOnDevice(font);

  let current = doc();
  while (current && isOpen(font)) {
    setSaveState("saving");
    try {
      const updatedAt = await writeCopy(font, current);
      if (!isOpen(font)) return false;
      font.baseUpdatedAt = updatedAt;
    } catch (error) {
      if (!isOpen(font)) return false;
      const status = error instanceof ApiError ? error.status : 500;
      persistDraft(font);
      if (status === 404) {
        markDeleted(font);
        return false;
      }
      setSaveState(status === 409 ? "conflict" : status === 0 ? "offline" : "error");
      if (status === 413) toast("This font is too big to save online. It stays on this device.", "error");
      // Offline, server hiccups and rate limits retry; a rejected request doesn't.
      if (status === 0 || status >= 500) scheduleSave(font, 6000);
      else if (status === 429) scheduleSave(font, 30_000);
      return false;
    }

    clearTimeout(font.saveTimer);
    clearTimeout(font.draftTimer);
    const latest = doc();
    if (latest !== current) {
      // The next draft includes the edits from this successful write.
      persistDraft(font);
      current = latest;
      continue;
    }
    forgetDraft(font.accountId, font.id);
    setSaveState("saved");
    if (font.changedSinceSnapshot && Date.now() - font.lastSnapshotAt > SNAPSHOT_EVERY) void snapshot("Autosave", true);
    return true;
  }
  return !current;
}

/** The font was deleted on another device: its document stays here (and its draft survives pruning) until it's kept or left. */
function markDeleted(font: OpenFont) {
  keepDraft(font.accountId, font.id);
  setSaveState("deleted");
  deletedNotice();
}

function deletedNotice() {
  toast("This font was deleted on another device. Your changes are still on this device.", "error", { label: "Keep as a new font", run: () => void keepAsNewFont() });
}

/** Saves the open document as a new font after its own was deleted elsewhere, and opens it. */
export function keepAsNewFont() {
  const font = opened();
  const current = doc();
  if (!font || !current || !isOpen(font) || saveState() !== "deleted") return;
  return font.resolving ??= saveAsNew(font, current).finally(() => { font.resolving = undefined; });
}

async function saveAsNew(font: OpenFont, current: FontDoc) {
  try {
    const created = await api.createFont(payloadOf(current));
    if (!isOpen(font)) return;
    const latest = doc();
    // edits made while it was being created come along as that font's draft
    if (latest && latest !== current) writeDraft(font.accountId, created.id, latest, created.updatedAt);
    clearTimeout(font.draftTimer);
    forgetDraft(font.accountId, font.id);
    setSaveState("saved");
    toast(`Saved “${created.name}” as a new font.`);
    const r = route();
    navigate({ name: "font", id: created.id, view: r.name === "font" ? r.view : "design" });
  } catch (error) {
    if (isOpen(font)) toast(error instanceof Error ? error.message : "Could not save it as a new font", "error");
  }
}

/** Tells why ⌘S couldn't save the open account font. */
export function explainUnsaved() {
  const state = saveState();
  if (state === "deleted") deletedNotice();
  else if (state === "conflict") toast("Not saved: this font was changed on another device. Choose which copy to keep.");
  else if (state === "offline") toast("Saved on this device, syncing when online");
  else toast("Couldn't save yet. Your changes are kept on this device.", "error");
}

let warnedStorageFull = false;

function saveOnDevice(font: OpenFont): boolean {
  const current = doc();
  clearTimeout(font.draftTimer);
  if (movedAway.has(font)) return true;
  if (!current || writeDeviceFont(current)) {
    warnedStorageFull = false;
    setSaveState("saved");
    return true;
  }
  // every later change tries again; the warning comes once per failure
  setSaveState("error");
  if (!warnedStorageFull) {
    warnedStorageFull = true;
    toast("This browser's storage is full, so your latest changes aren't kept here. Export the font, or sign in to move it into your account.", "error", {
      label: "Export .otf",
      run: () => { const latest = doc(); if (latest) void import("../export/download-font").then(({ downloadFont }) => downloadFont(latest)); },
    });
  }
  return false;
}

// Another tab changed the font kept in this browser: show its version here. Once it's gone, another
// tab moved it into an account; check the session, which takes this tab there too.
onDeviceFontChange((raw) => {
  const font = opened();
  if (!font || !onDevice(font) || !isOpen(font)) return;
  if (raw === null) {
    movedAway.add(font);
    clearTimeout(font.draftTimer);
    clearTimeout(font.saveTimer);
    authClient.$store.notify("$sessionSignal");
    return;
  }
  let next: FontDoc;
  try {
    next = normalizeDoc(JSON.parse(raw));
  } catch {
    return;
  }
  clearTimeout(font.draftTimer);
  clearTimeout(font.saveTimer);
  batch(() => {
    setDoc(next);
    resetHistory();
    setSaveState("saved");
  });
  clearTimeout(faceTimer);
  faceTimer = setTimeout(refreshFace, 50);
  toast("Updated with changes from another tab");
});

window.addEventListener("online", () => {
  if (saveState() === "offline" || saveState() === "error") void flushSave();
});
window.addEventListener("beforeunload", (event) => {
  const font = opened();
  if (!font || !hasDraft()) return;
  persistDraft(font);
  // the device font is stored in this browser by now, unless its storage is full
  if (!onDevice(font) || saveState() === "error") event.preventDefault();
});

function resetHistory() {
  past = [];
  future = [];
  transientBase = null;
  setHistoryTick((tick) => tick + 1);
}

function replaceFont(next: OpenFont | null, error: string | null = null) {
  const previous = opened();
  clearTimeout(previous?.saveTimer);
  clearTimeout(previous?.draftTimer);
  batch(() => {
    setOpened(next);
    setDoc(null);
    setLoadError(error);
    setSaveState("idle");
    setVersions([]);
    resetHistory();
    clearFace();
  });
}

function installCopy(font: OpenFont, raw: unknown, base: number | undefined, state: SaveState) {
  const next = normalizeDoc(raw);
  font.baseUpdatedAt = base;
  font.lastSnapshotAt = Date.now();
  font.changedSinceSnapshot = false;
  batch(() => {
    resetHistory();
    setDoc(next);
    setSaveState(state);
  });
  clearTimeout(faceTimer);
  void refreshFace();
}

async function settleCurrent(font: OpenFont) {
  if (hasDraft()) persistDraft(font);
  await flushSave();
}

export async function openFont(id: string) {
  const owner = ownerFor(id);
  if (!owner || (requested?.id === id && requested.accountId === owner)) return;
  const previous = opened();
  if (previous?.id === id && previous.accountId === owner) {
    requested = previous;
    return;
  }

  const font: OpenFont = { id, accountId: owner, lastSnapshotAt: Date.now(), changedSinceSnapshot: false, versionRevision: 0 };
  requested = font;
  if (previous && isOpen(previous)) await settleCurrent(previous);
  if (requested !== font || ownerFor(id) !== owner) return;

  replaceFont(font);
  if (owner === DEVICE_OWNER) {
    installCopy(font, usableDeviceFont() ?? newDoc("Untitled", "template"), undefined, "saved");
    return;
  }
  const draft = readDraft(owner, id);
  try {
    const record = await api.openFont(id);
    if (!isOpen(font)) return;
    if (draft && sameDoc(draft.doc, record.doc)) {
      // already saved, e.g. by a save whose response never arrived
      forgetDraft(owner, id);
      installCopy(font, record.doc, record.updatedAt, "saved");
    } else if (draft && draft.base === record.updatedAt) {
      installCopy(font, draft.doc, record.updatedAt, "dirty");
      toast("Recovered changes that hadn't synced yet.");
      void flushSave();
    } else if (draft) {
      // changed elsewhere since: the draft stays until Load latest or Keep mine
      installCopy(font, draft.doc, draft.base, "conflict");
      toast("Recovered changes that hadn't synced yet. This font was also changed on another device.");
    } else {
      installCopy(font, record.doc, record.updatedAt, "saved");
    }
    void loadVersions();
  } catch (error) {
    if (!isOpen(font)) return;
    if (error instanceof ApiError && error.status === 404) {
      if (draft) {
        installCopy(font, draft.doc, undefined, "saved");
        markDeleted(font);
      } else replaceFont(null, "This font doesn't exist anymore.");
    } else if (draft) {
      installCopy(font, draft.doc, draft.base, "offline");
      toast("Opened the copy saved on this device.");
    } else {
      replaceFont(null, error instanceof Error ? error.message : "Could not open this font");
    }
    if (!opened() && requested === font) requested = null;
  }
}

export async function closeFont() {
  requested = null;
  const font = opened();
  if (!font) return;
  await settleCurrent(font);
  if (!requested && opened() === font) dropFont();
}

/** Releases the document immediately when its account changes. */
export function dropFont() {
  requested = null;
  const font = opened();
  if (font && hasDraft()) persistDraft(font);
  replaceFont(null);
}

export function resolveConflict(keepLocal: boolean) {
  const font = opened();
  if (!font || !isOpen(font) || saveState() !== "conflict") return;
  return font.resolving ??= resolveCopy(font, keepLocal).finally(() => { font.resolving = undefined; });
}

async function resolveCopy(font: OpenFont, keepLocal: boolean) {
  try {
    const record = await api.getFont(font.id);
    if (!isOpen(font)) return;
    if (keepLocal) {
      if (!sameDoc(record.doc, doc())) await api.createVersion(font.id, { ...payloadOf(normalizeDoc(record.doc)), label: "From another device" });
      if (!isOpen(font)) return;
      font.baseUpdatedAt = record.updatedAt;
      setSaveState("dirty");
      await flushSave();
    } else {
      clearTimeout(font.draftTimer);
      forgetDraft(font.accountId, font.id);
      installCopy(font, record.doc, record.updatedAt, "saved");
    }
    if (isOpen(font)) void loadVersions();
  } catch (error) {
    if (!isOpen(font)) return;
    if (error instanceof ApiError && error.status === 404) markDeleted(font);
    else toast(error instanceof Error ? error.message : keepLocal ? "Could not save your copy" : "Could not load the latest copy", "error");
  }
}

/**
 * Loads the saved copy of the open font if it's newer than what this tab has (an agent changed it
 * while the tab was away) and nothing here is unsaved. Resolves whether it did.
 */
let reloadRun = 0;
export async function reloadIfChanged(id: string): Promise<"reloaded" | "current" | "busy" | "deleted" | "failed"> {
  const font = opened();
  if (!font || font.id !== id || !isOpen(font) || onDevice(font)) return "current";
  if (hasDraft() || font.saving) return "busy";
  const base = font.baseUpdatedAt;
  // only the latest reload may install what it fetched: an older one answering late would bring an older copy
  const run = ++reloadRun;
  try {
    const record = await api.getFont(id);
    if (run !== reloadRun) return "busy";
    // a save that landed meanwhile moved the base on: this copy may be older than it
    if (!isOpen(font) || hasDraft() || font.saving || font.baseUpdatedAt !== base) return "busy";
    if (record.updatedAt === base) return "current";
    installCopy(font, record.doc, record.updatedAt, "saved");
    void loadVersions();
    return "reloaded";
  } catch (error) {
    // gone, not unreachable: say so like a save would, instead of retrying on every notice
    if (run !== reloadRun) return "busy";
    if (error instanceof ApiError && error.status === 404 && isOpen(font)) {
      // a save that started meanwhile would mark it saved when it lands: let it land first
      const inFlight: Promise<boolean> | undefined = (font as OpenFont).saving;
      await inFlight?.catch(() => false);
      if (isOpen(font) && saveState() !== "deleted") markDeleted(font);
      return "deleted";
    }
    return "failed";
  }
}

// ---- saved versions ----------------------------------------------------------

export async function loadVersions() {
  const font = opened();
  if (!font || !isOpen(font) || onDevice(font)) return;
  const revision = ++font.versionRevision;
  try {
    const list = await api.listVersions(font.id);
    if (isOpen(font) && font.versionRevision === revision) setVersions(list);
  } catch {
    // History stays as it was.
  }
}

/** Saves a version now; without a label it's numbered. Returns it, or null when it couldn't be saved. */
export async function snapshot(label?: string, auto = false, quiet = false): Promise<VersionSummary | null> {
  if (!auto && !quiet) track("version_saved");
  const font = opened();
  const current = doc();
  if (!font || !current || !isOpen(font) || onDevice(font)) return null;
  label ||= `Version ${Math.max(0, ...versions().map((v) => Number(/^Version (\d+)$/.exec(v.label)?.[1] ?? 0))) + 1}`;
  try {
    const version = await api.createVersion(font.id, { ...payloadOf(current), label, auto });
    if (!isOpen(font)) return null;
    font.lastSnapshotAt = Date.now();
    font.changedSinceSnapshot = doc() !== current;
    font.versionRevision++;
    setVersions((list) => [version, ...list.filter((item) => item.id !== version.id)]);
    if (!auto && !quiet) {
      play("success");
      toast(`Saved version “${version.label}”`);
    }
    return version;
  } catch (error) {
    if (isOpen(font) && !auto) toast(error instanceof Error ? error.message : "Could not save the version", "error");
    return null;
  }
}

/** Restores a version after checkpointing the current state; resolves whether it was restored. */
export async function restoreVersion(version: VersionSummary): Promise<boolean> {
  const font = opened();
  if (!font || !isOpen(font)) return false;
  try {
    const full = await api.getVersion(version.id);
    if (!isOpen(font)) return false;
    const checkpoint = await snapshot(`Before restoring “${version.label}”`, true);
    if (!checkpoint) throw new Error("Couldn't save a checkpoint first, so nothing was restored");
    if (!isOpen(font)) return false;
    mutate(() => normalizeDoc(full.doc));
    track("version_restored");
    toast(`Restored “${version.label}”. Undo brings back what you had.`, "info", {
      label: "Undo",
      run: () => { if (isOpen(font)) undo(); },
    });
    return true;
  } catch (error) {
    if (isOpen(font)) toast(error instanceof Error ? error.message : "Could not restore that version", "error");
    return false;
  }
}

export async function removeVersion(version: VersionSummary) {
  const font = opened();
  if (!font || !isOpen(font)) return;
  try {
    await api.deleteVersion(version.id);
    if (!isOpen(font)) return;
    font.versionRevision++;
    setVersions((list) => list.filter((item) => item.id !== version.id));
  } catch (error) {
    if (isOpen(font)) toast(error instanceof Error ? error.message : "Could not delete the version", "error");
  }
}

export async function renameVersion(version: VersionSummary, label: string) {
  const font = opened();
  if (!font || !isOpen(font)) return;
  try {
    await api.renameVersion(version.id, label);
    if (!isOpen(font)) return;
    font.versionRevision++;
    setVersions((list) => list.map((item) => item.id === version.id ? { ...item, label, auto: false } : item));
  } catch (error) {
    if (isOpen(font)) toast(error instanceof Error ? error.message : "Could not rename the version", "error");
  }
}

/**
 * After signing in, the font made on this device moves into the account.
 * Returns the new font's id, or null when there was nothing to move or it couldn't be saved.
 */
export async function adoptDeviceFont(): Promise<string | null> {
  if (!accountId() || !hasDeviceFont()) return null;
  const local = usableDeviceFont();
  // taken out first, so another tab signing in at the same moment can't move it twice
  forgetDeviceFont();
  // never changed from how it started: nothing worth a font in the account
  if (!local || sameDoc(local, newDoc("Untitled", "template"))) return null;
  try {
    const payload = await payloadInBackground(local);
    const created = await api.createFont(payload);
    // a first version, so its history starts with what was made before signing in
    void api.createVersion(created.id, { ...payload, label: "From this browser" }).catch(() => {});
    toast(`Saved “${created.name}” to your account.`);
    return created.id;
  } catch (error) {
    writeDeviceFont(local);
    toast(error instanceof Error ? error.message : "Could not move your font into your account", "error");
    return null;
  }
}

/** The font kept in this browser, or null when there is none or it can no longer be read. */
function usableDeviceFont(): FontDoc | null {
  const raw = readDeviceFont() as { glyphs?: unknown } | null;
  if (!raw || typeof raw !== "object" || (raw.glyphs != null && typeof raw.glyphs !== "object")) return null;
  try {
    return normalizeDoc(raw);
  } catch {
    return null;
  }
}
