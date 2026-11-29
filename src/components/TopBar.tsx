import { For, Show } from "solid-js";
import type { View } from "../types/ui";
import { route } from "../lib/router";
import { canRedo, canUndo, doc, fontId, redo, saveState, setName, undo, versions } from "../lib/store";
import { historyOpen, setHistoryOpen, setSettingsOpen } from "../lib/ui-state";
import { downloadFont } from "../lib/otf";
import { Icon } from "./ui/Icon";

const SAVE_LABEL: Record<string, string> = {
  idle: "",
  dirty: "Unsaved",
  saving: "Saving…",
  saved: "Saved",
  offline: "Offline · kept on this device",
  error: "Couldn't save · retrying",
};

const VIEWS: { value: View; label: string; icon: string; title: string }[] = [
  { value: "design", label: "Design", icon: "sliders", title: "Shape the whole font with parameters" },
  { value: "glyphs", label: "Glyphs", icon: "points", title: "Edit each letter point by point" },
  { value: "write", label: "Write", icon: "pencil", title: "Write letters by hand" },
  { value: "test", label: "Test", icon: "type", title: "Type with your font and export it" },
];

/** The thin top row: wordmark, font name and document state. */
export function ChromeBar() {
  const inFont = () => route().name === "font" && !!doc();
  return (
    <header class="chrome">
      <a class="wordmark" href="#/" aria-label="create, all fonts">create</a>
      <Show when={inFont()}>
        <span class="chrome-sep">/</span>
        <input
          class="name-input"
          aria-label="Font name"
          value={doc()!.name}
          size={Math.max(6, Math.min(28, doc()!.name.length + 1))}
          onChange={(e) => setName(e.currentTarget.value.trim() || "Untitled")}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
      </Show>
      <div class="spacer" />
      <Show when={inFont()}>
        <span class="save-state" data-state={saveState()} role="status" aria-live="polite">
          <span class="dot" />
          {SAVE_LABEL[saveState()]}
        </span>
        <button class="btn btn-ghost btn-icon btn-sm" title="Undo (⌘Z)" aria-label="Undo" disabled={!canUndo()} onClick={undo}>
          <Icon name="undo" />
        </button>
        <button class="btn btn-ghost btn-icon btn-sm" title="Redo (⇧⌘Z)" aria-label="Redo" disabled={!canRedo()} onClick={redo}>
          <Icon name="redo" />
        </button>
        <button class="btn btn-sm" aria-pressed={historyOpen()} onClick={() => setHistoryOpen(!historyOpen())} title="Versions of this font">
          <Icon name="history" />
          History
          <Show when={versions().length}>
            <span class="mono faint">{versions().length}</span>
          </Show>
        </button>
      </Show>
    </header>
  );
}

/** Underlined tabs at the top of the surface, with the page's main action on the right. */
export function TabBar() {
  const r = () => route();
  return (
    <nav class="tabbar" aria-label="Sections">
      <Show
        when={r().name === "font" && doc()}
        fallback={
          <>
            <a class="tab" href="#/" aria-current="page">Fonts</a>
            <div class="tabbar-actions">
              <button class="btn btn-sm" onClick={() => setSettingsOpen(true)}>
                <Icon name="key" /> Sync devices
              </button>
            </div>
          </>
        }
      >
        <For each={VIEWS}>
          {(v) => (
            <a class="tab" href={`#/f/${fontId()}/${v.value}`} title={v.title} aria-current={(r() as { view?: View }).view === v.value ? "page" : undefined}>
              <Icon name={v.icon} />
              <span class="tab-label">{v.label}</span>
            </a>
          )}
        </For>
        <div class="tabbar-actions">
          <button class="btn btn-primary btn-sm" onClick={() => downloadFont(doc()!)} title="Download an OpenType font file">
            <Icon name="download" />
            Export .otf
          </button>
        </div>
      </Show>
    </nav>
  );
}
