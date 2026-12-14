import { createEffect, createRoot } from "solid-js";
import type { FontDoc } from "../../types/font";
import type { View } from "../../types/ui";
import type { AgentBackend, AgentFont, OpResult } from "../../types/agent";
import type { FontFormat } from "../../types/export";
import { api } from "../data/api";
import { userEmail } from "../data/auth";
import { normalizeDoc } from "../font/doc";
import { payloadInBackground } from "../font/live-font";
import { navigate, route } from "../app/router";
import { toast } from "../app/toasts";
import * as store from "../data/store";
import { setHistoryOpen, setSelectedChar, selectedChar } from "../app/ui-state";
import { createOps, fail, type Ops } from "./ops";

/**
 * Agent tools in this tab: the backend for ops.ts that works on the open editor, so every change shows
 * up live, takes one undo step and saves like any other edit.
 */

/** Waits until the editor reaches a state, without depending on animation frames (background tabs have none). */
function until<T>(read: () => T | null | undefined | false, ms = 20000, what = "the editor"): Promise<T> {
  return new Promise((resolve, reject) =>
    createRoot((dispose) => {
      const timer = setTimeout(() => { dispose(); reject(new Error(`Timed out waiting for ${what}`)); }, ms);
      createEffect(() => {
        const value = read();
        if (value) { clearTimeout(timer); queueMicrotask(dispose); resolve(value); }
      });
    }),
  );
}

const currentView = (): View => { const r = route(); return r.name === "font" ? r.view : "design"; };

async function knownFont(id: string) {
  if (!(await api.listFonts()).some((f) => f.id === id)) fail(`No font with id "${id}" in this account (see list_fonts)`);
}

/** Opens a font in the user's editor and waits for it; on failure the editor goes back where it was. */
async function openInEditor(id: string, view: View = currentView()): Promise<AgentFont> {
  await knownFont(id);
  const back = route();
  navigate({ name: "font", id, view });
  try {
    await until(() => store.fontId() === id && (store.doc() || store.loadError()), 20000, "the font to open");
  } catch (error) {
    navigate(back);
    throw error;
  }
  if (store.loadError() || !store.doc()) {
    const reason = store.loadError();
    navigate(back);
    fail(`Couldn't open font ${id}: ${reason ?? "it didn't load"}`);
  }
  return { id, doc: store.doc()!, open: true };
}

/** The open font, or the one asked for: edits open it in the editor, reads load a copy and leave the editor alone. */
async function target(wanted: string | undefined, edit: boolean): Promise<AgentFont> {
  const openId = store.fontId();
  if (!wanted || wanted === openId) {
    if (!openId || !store.doc()) fail("No font is open in the editor. Pass fontId (see list_fonts) or call open_font first.");
    return { id: openId, doc: store.doc()!, open: true };
  }
  if (edit) return openInEditor(wanted);
  await knownFont(wanted);
  return { id: wanted, doc: normalizeDoc((await api.getFont(wanted)).doc), open: false };
}

/** Saves the edit to the account now, and says honestly whether that worked. */
async function saved(): Promise<{ saved: boolean; note?: string }> {
  const ok = await store.flushSave();
  return ok ? { saved: true } : { saved: false, note: `Changed in the editor but not saved to the account yet (${store.saveState()}); it saves when the editor can.` };
}

/** An agent's first change to a font in a while saves a version from before it, so the user can go back. */
const CHECKPOINT_GAP = 20 * 60 * 1000;
const checkpointed = new Map<string, number>();
async function checkpoint(id: string, client: string) {
  if (Date.now() - (checkpointed.get(id) ?? 0) < CHECKPOINT_GAP) return;
  const version = await store.snapshot(`Before ${client}'s changes`, false, true);
  if (!version) return;
  checkpointed.set(id, Date.now());
  toast(`${client} is changing this font. The version from before is in History.`, "info", { label: "History", run: () => setHistoryOpen(true) });
}

let exports: Promise<typeof import("../export/webfont-export")> | undefined;

function editorBackend(client: string): AgentBackend {
  return {
    where: "editor",
    account: userEmail(),
    editorUrl: location.origin,
    async current() {
      const id = store.fontId(), d = store.doc();
      return id && d ? { id, name: d.name, view: currentView(), selectedChar: selectedChar(), saveState: store.saveState() } : null;
    },
    listFonts: () => api.listFonts(),
    read: (id) => target(id, false),
    async edit(id, change, select) {
      const f = await target(id, true);
      await checkpoint(f.id, client);
      // the user may have opened another font while the version saved
      if (store.fontId() !== f.id || !store.doc()) fail("The user switched to another font just now; nothing was changed. Check get_basic_info and try again.");
      store.mutate(change);
      if (select) setSelectedChar(select);
      return { id: f.id, doc: store.doc()!, open: true, ...(await saved()) };
    },
    async create(doc: FontDoc, view: View) {
      const created = await api.createFont(await payloadInBackground(doc));
      checkpointed.set(created.id, Date.now());
      navigate({ name: "font", id: created.id, view });
      await until(() => store.fontId() === created.id && store.doc(), 20000, "the new font to open");
      return { id: created.id, doc: store.doc()!, open: true };
    },
    async open(id, view) {
      const v = view ?? currentView();
      const f = await openInEditor(id, v);
      return { ...f, view: v };
    },
    async versions(id) {
      const f = await target(id, false);
      return f.open ? (await store.loadVersions(), store.versions()) : api.listVersions(f.id);
    },
    async snapshot(id, label) {
      await target(id, true);
      return (await store.snapshot(label)) ?? fail("Couldn't save a version (fonts made without an account have no history)");
    },
    async restore(id, versionId) {
      await target(id, true);
      await store.loadVersions();
      const v = store.versions().find((x) => x.id === versionId) ?? fail(`No version ${versionId} on this font (see list_versions)`);
      const before = store.doc();
      const ok = await store.restoreVersion(v);
      if (!ok || store.doc() === before) fail(`Couldn't restore “${v.label}”; the font is unchanged`);
      return { label: v.label, ...(await saved()) };
    },
    async step(id, direction, steps) {
      await target(id, true);
      const can = direction === "undo" ? store.canUndo : store.canRedo;
      let done = 0;
      for (; done < steps && can(); done++) (direction === "undo" ? store.undo : store.redo)();
      const result = done ? await saved() : { saved: true };
      return { steps: done, ...result, reason: done ? undefined : direction === "undo" ? "Nothing to undo (history covers only the font open in the editor, since it was opened)." : "Nothing to redo." };
    },
    async show(id, view, char) {
      const f = await target(id, true);
      const v = view ?? currentView();
      if (char !== undefined) setSelectedChar(char);
      navigate({ name: "font", id: f.id, view: v });
      return `Showing ${v}${char ? ` at “${char}”` : ""}.`;
    },
    async build(doc: FontDoc, formats: FontFormat[]) {
      return (await this.buildMany!([doc], formats))[0];
    },
    async buildMany(docs: FontDoc[], formats: FontFormat[]) {
      // off the main thread, a few at a time, so the editor stays responsive while it builds
      const { ExportPool } = await (exports ??= import("../export/webfont-export"));
      const pool = new ExportPool(Math.max(1, Math.min(3, docs.length, (navigator.hardwareConcurrency ?? 2) - 1)));
      try { return await Promise.all(docs.map((d) => pool.build(d, formats))); } finally { pool.close(); }
    },
    saveState: () => store.saveState(),
  };
}

/** One set of tools per signed-in account and app. */
const opsByClient = new Map<string, Ops>();

/** Runs one tool call from an agent on the open editor, one at a time. */
let queue = Promise.resolve<unknown>(undefined);
export function runOp(op: string, args: Record<string, unknown>, deadline = Infinity, client = "An agent"): Promise<OpResult> {
  const key = `${userEmail()}\n${client}`;
  let ops = opsByClient.get(key);
  if (!ops) opsByClient.set(key, (ops = createOps(editorBackend(client))));
  const fn = ops[op];
  if (!fn) return Promise.reject(new Error(`Unknown tool "${op}"`));
  const result = queue.then(() => {
    if (Date.now() > deadline) fail("Skipped: this call waited too long behind others and the agent stopped waiting. Nothing was changed.");
    return fn(args ?? {});
  });
  queue = result.catch(() => undefined);
  return result;
}
