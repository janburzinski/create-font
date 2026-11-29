import { For, Show, createSignal, onMount } from "solid-js";
import type { FontSummary } from "../types/font";
import { api } from "../lib/api";
import { newDoc } from "../lib/doc";
import { navigate } from "../lib/router";
import { payloadOf, toast } from "../lib/store";
import { settingsOpen, setSettingsOpen } from "../lib/ui-state";
import { timeAgo } from "../lib/format";
import { Icon } from "../components/ui/Icon";
import { PreviewSvg } from "../components/GlyphTile";
import { NewFontDialog, SettingsDialog } from "../components/Dialogs";

export function Library() {
  const [fonts, setFonts] = createSignal<FontSummary[] | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [newOpen, setNewOpen] = createSignal(false);
  const [confirmDel, setConfirmDel] = createSignal<string | null>(null);

  const load = async () => {
    setError(null);
    try {
      setFonts(await api.listFonts());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load your fonts");
      setFonts([]);
    }
  };
  onMount(load);

  const create = async (name: string, start: "template" | "blank") => {
    try {
      const doc = newDoc(name, start);
      const f = await api.createFont(payloadOf(doc));
      setNewOpen(false);
      navigate({ name: "font", id: f.id, view: start === "blank" ? "write" : "design" });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not create the font", "error");
    }
  };

  const duplicate = async (f: FontSummary) => {
    try {
      const rec = await api.getFont(f.id);
      const doc = { ...rec.doc, name: rec.doc.name + " copy" };
      const copy = await api.createFont(payloadOf(doc));
      setFonts((l) => [copy, ...(l ?? [])]);
      toast(`Duplicated “${f.name}”`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not duplicate", "error");
    }
  };

  const remove = async (f: FontSummary) => {
    try {
      await api.deleteFont(f.id);
      setFonts((l) => (l ?? []).filter((x) => x.id !== f.id));
      localStorage.removeItem(`create:draft:${f.id}`);
      toast(`Deleted “${f.name}”`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not delete", "error");
    }
  };

  return (
    <div class="library">
      <div class="library-inner">
        <div class="lib-hero">
          <div>
            <h1>{fonts() == null ? "Fonts" : fonts()!.length === 0 ? "No fonts yet" : fonts()!.length === 1 ? "1 font" : `${fonts()!.length} fonts`}</h1>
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
              {(f) => (
                <div class="card" role="link" tabIndex={0} onClick={() => navigate({ name: "font", id: f.id, view: "design" })}
                  onKeyDown={(e) => e.key === "Enter" && navigate({ name: "font", id: f.id, view: "design" })}>
                  <div class="card-preview"><PreviewSvg preview={f.preview} /></div>
                  <div class="card-body">
                    <div class="meta">
                      <div class="title">{f.name}</div>
                      <div class="sub">{f.glyphCount} glyphs · edited {timeAgo(f.updatedAt)}</div>
                    </div>
                    <button class="btn btn-ghost btn-icon btn-sm" title="Duplicate" aria-label={`Duplicate ${f.name}`} onClick={(e) => { e.stopPropagation(); void duplicate(f); }}>
                      <Icon name="copy" />
                    </button>
                    <Show
                      when={confirmDel() === f.id}
                      fallback={
                        <button class="btn btn-ghost btn-icon btn-sm" title="Delete" aria-label={`Delete ${f.name}`} onClick={(e) => { e.stopPropagation(); setConfirmDel(f.id); }}>
                          <Icon name="trash" />
                        </button>
                      }
                    >
                      <button class="btn btn-sm btn-danger" onClick={(e) => { e.stopPropagation(); setConfirmDel(null); void remove(f); }} onBlur={() => setConfirmDel(null)} ref={(el) => queueMicrotask(() => el.focus())}>
                        Delete
                      </button>
                    </Show>
                  </div>
                </div>
              )}
            </For>
          </div>
        </Show>
      </div>
      <NewFontDialog open={newOpen()} onClose={() => setNewOpen(false)} onCreate={create} />
      <SettingsDialog open={settingsOpen()} onClose={() => setSettingsOpen(false)} onKeyChanged={load} />
    </div>
  );
}
