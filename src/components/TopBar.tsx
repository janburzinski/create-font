import { Show } from "solid-js";
import type { View } from "../types/ui";
import { route, navigate } from "../lib/router";
import { canRedo, canUndo, doc, fontId, redo, saveState, setName, undo, versions } from "../lib/store";
import { historyOpen, setHistoryOpen, setSettingsOpen } from "../lib/ui-state";
import { downloadFont } from "../lib/otf";
import { Icon, LogoMark } from "./ui/Icon";
import { Segmented } from "./ui/Segmented";

const SAVE_LABEL: Record<string, string> = {
  idle: "",
  dirty: "Unsaved",
  saving: "Saving…",
  saved: "Saved",
  offline: "Offline, kept locally",
  error: "Couldn't save, retrying",
};

export function TopBar() {
  const view = () => {
    const r = route();
    return r.name === "font" ? r.view : "design";
  };
  return (
    <header class="topbar">
      <a class="brand" href="#/" aria-label="Inkform library">
        <LogoMark />
        <span class="hide-sm">Inkform</span>
      </a>
      <Show when={route().name === "font" && doc()}>
        <span class="crumb-sep hide-sm">/</span>
        <input
          class="name-input"
          aria-label="Font name"
          value={doc()!.name}
          size={Math.max(6, Math.min(24, doc()!.name.length + 1))}
          onChange={(e) => setName(e.currentTarget.value.trim() || "Untitled")}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
        <div class="spacer" />
        <div class="tabs-center">
          <Segmented<View>
            label="Workspace"
            value={view()}
            onChange={(v) => navigate({ name: "font", id: fontId()!, view: v })}
            options={[
              { value: "design", label: <><Icon name="sliders" /> <span class="tab-label">Design</span></>, title: "Shape the whole font with parameters" },
              { value: "glyphs", label: <><Icon name="points" /> <span class="tab-label">Glyphs</span></>, title: "Edit each letter point by point" },
              { value: "write", label: <><Icon name="pencil" /> <span class="tab-label">Write</span></>, title: "Write letters by hand" },
              { value: "test", label: <><Icon name="type" /> <span class="tab-label">Test</span></>, title: "Type with your font and export it" },
            ]}
          />
        </div>
        <div class="spacer" />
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
          <span class="hide-sm">History</span>
          <Show when={versions().length}>
            <span class="mono faint">{versions().length}</span>
          </Show>
        </button>
        <button class="btn btn-primary btn-sm" onClick={() => downloadFont(doc()!)} title="Download an OpenType font file">
          <Icon name="download" />
          <span class="hide-sm">Export .otf</span>
        </button>
      </Show>
      <Show when={route().name === "library"}>
        <div class="spacer" />
        <button class="btn btn-sm" onClick={() => setSettingsOpen(true)}>
          <Icon name="key" /> Sync devices
        </button>
      </Show>
    </header>
  );
}
