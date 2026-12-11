import { track } from "../lib/app/analytics";
import { For, Show, Suspense, createMemo, createSignal, lazy, onCleanup, onMount } from "solid-js";
import type { FontSummary } from "../types/font";
import { api } from "../lib/data/api";
import { navigate } from "../lib/app/router";
import { forgetDraft, pruneDrafts } from "../lib/data/drafts";
import { toast } from "../lib/app/toasts";
import { timeAgo } from "../lib/app/format";
import { Icon } from "../components/ui/Icon";
import { PreviewSvg } from "../components/panels/PreviewSvg";
import { Popover } from "../components/ui/Popover";

const NewFontDialog = lazy(() => import("../components/library/NewFontDialog").then(({ NewFontDialog }) => ({ default: NewFontDialog })));

export function Library(props: { accountId: string; preloadFont: () => void }) {
  const owner = props.accountId;
  let mounted = true;
  onCleanup(() => { mounted = false; });
  const [fonts, setFonts] = createSignal<FontSummary[] | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [newOpen, setNewOpen] = createSignal(false);
  const mountNewDialog = createMemo((mounted) => mounted || newOpen(), false);
  const [confirmDel, setConfirmDel] = createSignal<string | null>(null);

  const load = async () => {
    setError(null);
    try {
      const list = await api.listFonts();
      if (!mounted) return;
      setFonts(list);
      // the list holds every font, so drafts for anything not in it are orphans
      if (list.length < 200) pruneDrafts(owner, list.map((f) => f.id));
    } catch (err) {
      if (!mounted) return;
      setError(err instanceof Error ? err.message : "Could not load your fonts");
      setFonts([]);
    }
  };
  onMount(load);

  const create = async (name: string, start: "template" | "blank") => {
    try {
      const [{ newDoc }, { payloadInBackground }] = await Promise.all([import("../lib/font/doc"), import("../lib/font/live-font")]);
      if (!mounted) return;
      const f = await api.createFont(await payloadInBackground(newDoc(name, start)));
      track("font_created", { start });
      if (!mounted) return;
      setNewOpen(false);
      navigate({ name: "font", id: f.id, view: start === "blank" ? "write" : "design" });
    } catch (err) {
      if (mounted) toast(err instanceof Error ? err.message : "Could not create the font", "error");
    }
  };

  const duplicate = async (f: FontSummary) => {
    try {
      const [{ payloadInBackground }, rec] = await Promise.all([import("../lib/font/live-font"), api.getFont(f.id)]);
      if (!mounted) return;
      const copy = await api.createFont(await payloadInBackground({ ...rec.doc, name: rec.doc.name + " copy" }));
      track("font_duplicated");
      if (!mounted) return;
      setFonts((l) => [copy, ...(l ?? [])]);
      toast(`Duplicated “${f.name}”`);
    } catch (err) {
      if (mounted) toast(err instanceof Error ? err.message : "Could not duplicate", "error");
    }
  };

  const [deleting, setDeleting] = createSignal(false);
  const remove = async (f: FontSummary) => {
    setDeleting(true);
    try {
      await api.deleteFont(f.id);
      track("font_deleted", { glyphs: f.glyphCount });
      forgetDraft(owner, f.id);
      if (!mounted) return;
      setConfirmDel(null);
      setFonts((l) => (l ?? []).filter((x) => x.id !== f.id));
      toast(`Deleted “${f.name}”`);
    } catch (err) {
      if (mounted) toast(err instanceof Error ? err.message : "Could not delete", "error");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div class="library">
      <div class="library-inner">
        <div class="lib-hero">
          <div>
            <h1>{fonts() == null || error() ? "Fonts" : fonts()!.length === 0 ? "No fonts yet" : fonts()!.length === 1 ? "1 font" : `${fonts()!.length} fonts`}</h1>
            <p>Shape a typeface with parameters, edit every point, or write it by hand.</p>
          </div>
          <button class="btn btn-primary" onClick={() => setNewOpen(true)}>
            <Icon name="plus" /> New font
          </button>
        </div>
        <Show when={error()}>
          <div class="panel" style={{ padding: "14px 16px", "margin-bottom": "16px", display: "flex", gap: "12px", "align-items": "center", "justify-content": "space-between" }}>
            <span>{error()}</span>
            <button class="btn btn-sm" onClick={load}>Try again</button>
          </div>
        </Show>
        <Show when={fonts()} fallback={<div class="center-fill" style={{ height: "200px" }}><div class="spinner" /></div>}>
          <div class="cards">
            <button class="card card-new" onClick={() => setNewOpen(true)}>
              <Icon name="plus" size={18} />
              <span>Start a new font</span>
            </button>
            <For each={fonts()!}>
              {(f) => {
                let trash!: HTMLButtonElement;
                return (
                <div class="card" role="link" tabIndex={0} onPointerEnter={() => { props.preloadFont(); api.prefetchFont(f.id); }} onFocus={() => { props.preloadFont(); api.prefetchFont(f.id); }}
                  onClick={() => navigate({ name: "font", id: f.id, view: "design" })}
                  onKeyDown={(e) => e.key === "Enter" && navigate({ name: "font", id: f.id, view: "design" })}>
                  <div class="card-preview"><PreviewSvg preview={f.preview} /></div>
                  <div class="card-body">
                    <div class="title">{f.name}</div>
                    <div class="sub">{f.glyphCount} {f.glyphCount === 1 ? "glyph" : "glyphs"} · edited {timeAgo(f.updatedAt)}</div>
                    <button class="btn btn-ghost btn-icon btn-sm" title="Duplicate" aria-label={`Duplicate ${f.name}`} onClick={(e) => { e.stopPropagation(); void duplicate(f); }} onKeyDown={(e) => e.stopPropagation()}>
                      <Icon name="copy" />
                    </button>
                    <button
                      ref={trash}
                      class="btn btn-ghost btn-icon btn-sm"
                      classList={{ "is-open": confirmDel() === f.id }}
                      title="Delete"
                      aria-label={`Delete ${f.name}`}
                      aria-haspopup="dialog"
                      aria-expanded={confirmDel() === f.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDel(confirmDel() === f.id ? null : f.id);
                      }}
                      onKeyDown={(e) => e.stopPropagation()}
                    >
                      <Icon name="trash" />
                    </button>
                    <Show when={confirmDel() === f.id}>
                      <Popover
                        anchor={trash}
                        labelledby={`del-${f.id}`}
                        class="confirm-pop"
                        dismissible={!deleting()}
                        onClose={() => setConfirmDel(null)}
                      >
                        <p id={`del-${f.id}`} class="confirm-title">Delete “{f.name}”?</p>
                        <p class="confirm-sub">Its version history goes with it. You can't undo this.</p>
                        <div class="confirm-actions">
                          <button class="btn btn-sm" data-autofocus disabled={deleting()} onClick={() => { setConfirmDel(null); trash.focus(); }}>
                            Cancel
                          </button>
                          <button class="btn btn-sm btn-destructive" disabled={deleting()} onClick={() => void remove(f)}>
                            {deleting() ? "Deleting…" : "Delete"}
                          </button>
                        </div>
                      </Popover>
                    </Show>
                  </div>
                </div>
                );
              }}
            </For>
          </div>
        </Show>
      </div>
      <Show when={mountNewDialog()}>
        <Suspense>
          <NewFontDialog open={newOpen()} onClose={() => setNewOpen(false)} onCreate={create} />
        </Suspense>
      </Show>
    </div>
  );
}
