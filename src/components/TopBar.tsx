import { For, Show, createEffect, createSignal } from "solid-js";
import type { View } from "../types/ui";
import { route } from "../lib/router";
import { canRedo, canUndo, doc, fontId, keepLocalCopy, redo, saveState, setName, takeServerCopy, undo, versions } from "../lib/store";
import { canDock, historyOpen, previewDocked, setHistoryOpen, setPreviewDocked, setPreviewOpen } from "../lib/ui-state";
import { Menu } from "./ui/Menu";
import { setThemePref, themePref, type ThemePref } from "../lib/theme";
import { userEmail } from "../lib/auth";
import { signOut } from "../lib/account";
import { downloadFont } from "../lib/otf";
import { Icon } from "./ui/Icon";
import { play, setSoundOn, soundOn } from "../lib/sound";

const SAVE_PROBLEM: Record<string, string> = {
  offline: "Offline · changes stay on this device",
  error: "Couldn't save · retrying",
};

const VIEWS: { value: View; label: string; icon: string; title: string }[] = [
  { value: "design", label: "Design", icon: "sliders", title: "Shape the whole font with parameters" },
  { value: "glyphs", label: "Glyphs", icon: "points", title: "Edit each letter point by point" },
  { value: "write", label: "Write", icon: "pencil", title: "Write letters by hand" },
  { value: "test", label: "Test", icon: "type", title: "Type with your font and export it" },
];

const THEMES: { value: ThemePref; label: string; icon: string }[] = [
  { value: "system", label: "System", icon: "monitor" },
  { value: "light", label: "Light", icon: "sun" },
  { value: "dark", label: "Dark", icon: "moon" },
];

/** Light, dark, or whatever the device is set to. */
function ThemeButton() {
  let btn!: HTMLButtonElement;
  const [open, setOpen] = createSignal(false);
  const current = () => THEMES.find((t) => t.value === themePref())!;
  return (
    <>
      <button
        ref={btn}
        class="btn btn-ghost btn-icon btn-sm"
        aria-label={`Appearance: ${current().label}`}
        title="Appearance"
        aria-haspopup="menu"
        aria-expanded={open()}
        onClick={() => setOpen(!open())}
      >
        <Icon name={current().icon} />
      </button>
      <Show when={open()}>
        <Menu
          anchor={btn}
          label="Appearance"
          onClose={(refocus) => {
            setOpen(false);
            if (refocus) btn.focus();
          }}
          items={THEMES.map((t) => ({ label: t.label, icon: t.icon, checked: themePref() === t.value, onSelect: () => setThemePref(t.value) }))}
        />
      </Show>
    </>
  );
}

/** The font's name, editable in place; the box grows and shrinks with the text as you type. */
function NameField() {
  const [draft, setDraft] = createSignal(doc()?.name ?? "");
  const [editing, setEditing] = createSignal(false);
  // follow the saved name (undo, restore, another device) unless it's being typed
  createEffect(() => {
    const name = doc()?.name ?? "";
    if (!editing()) setDraft(name);
  });
  const commit = (el: HTMLInputElement) => {
    const name = el.value.trim() || "Untitled";
    setDraft(name);
    if (name !== doc()?.name) setName(name);
  };
  return (
    <span class="name-field" data-value={draft()}>
      <input
        class="name-input"
        aria-label="Font name"
        size={1}
        spellcheck={false}
        maxLength={80}
        value={draft()}
        onFocus={() => setEditing(true)}
        onInput={(e) => setDraft(e.currentTarget.value)}
        onBlur={(e) => {
          commit(e.currentTarget);
          setEditing(false);
          e.currentTarget.scrollLeft = 0;
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          else if (e.key === "Escape") {
            e.currentTarget.value = doc()?.name ?? "";
            setDraft(e.currentTarget.value);
            e.currentTarget.blur();
          }
        }}
      />
    </span>
  );
}

/** The thin top row: wordmark, font name and document state. */
export function ChromeBar() {
  const inFont = () => route().name === "font" && !!doc();
  return (
    <header class="chrome">
      <a class="wordmark" href="#/" aria-label="create, all fonts">create</a>
      <Show when={inFont()}>
        <span class="chrome-sep">/</span>
        <NameField />
      </Show>
      <div class="spacer" />
      <Show when={inFont()}>
        <span class="save-state" role="status" aria-live="polite">
          <Show when={SAVE_PROBLEM[saveState()]}>
            <span class="dot" />
            {SAVE_PROBLEM[saveState()]}
          </Show>
          <Show when={saveState() === "conflict"}>
            <span class="dot" />
            Changed on another device
            <button class="btn btn-sm" onClick={() => void takeServerCopy()} title="Throw away the changes on this device">Load latest</button>
            <button class="btn btn-sm" onClick={() => void keepLocalCopy()} title="Save this device's version; the other one stays in History">Keep mine</button>
          </Show>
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
      <ThemeButton />
      <button
        class="btn btn-ghost btn-icon btn-sm"
        data-silent
        aria-pressed={soundOn()}
        aria-label={soundOn() ? "Turn interface sounds off" : "Turn interface sounds on"}
        title={soundOn() ? "Sounds on" : "Sounds off"}
        onClick={() => {
          if (soundOn()) play("toggleOff");
          setSoundOn(!soundOn());
        }}
      >
        <Icon name={soundOn() ? "volume" : "volumeOff"} />
      </button>
    </header>
  );
}

/** Underlined tabs at the top of the surface, with the page's main action on the right. */
/** Preview opens full screen on click; right-click or long-press offers the side panel too. */
function PreviewButton() {
  let btn!: HTMLButtonElement;
  const [menu, setMenu] = createSignal(false);
  let timer: number | undefined;
  let held = false;
  const stop = () => clearTimeout(timer);
  return (
    <>
      <button
        ref={btn}
        class="btn btn-sm"
        classList={{ "is-on": previewDocked() && canDock() }}
        aria-haspopup="menu"
        aria-expanded={menu()}
        title="See your font as finished type · right-click for more"
        onClick={() => {
          if (held) return void (held = false);
          setPreviewOpen(true);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          stop();
          setMenu(true);
        }}
        onPointerDown={(e) => {
          held = false;
          if (e.pointerType === "mouse") return;
          timer = window.setTimeout(() => {
            held = true;
            setMenu(true);
          }, 450);
        }}
        onPointerUp={stop}
        onPointerLeave={stop}
        onPointerCancel={stop}
      >
        <Icon name="eye" />
        <span class="tab-label">Preview</span>
      </button>
      <Show when={menu()}>
        <Menu
          anchor={btn}
          label="Preview"
          onClose={(refocus) => {
            setMenu(false);
            if (refocus) btn.focus();
          }}
          items={[
            { label: "Open full screen", icon: "maximize", onSelect: () => setPreviewOpen(true) },
            previewDocked() && canDock()
              ? { label: "Close side panel", icon: "panelRight", onSelect: () => setPreviewDocked(false) }
              : { label: "Open on the right", icon: "panelRight", disabled: !canDock(), hint: canDock() ? undefined : "Window too narrow", onSelect: () => setPreviewDocked(true) },
          ]}
        />
      </Show>
    </>
  );
}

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
              <span class="account-email" title="Signed in as">{userEmail()}</span>
              <button class="btn btn-sm" onClick={() => void signOut()}>Sign out</button>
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
          <PreviewButton />
          <button class="btn btn-primary btn-sm" data-silent onClick={() => { downloadFont(doc()!); play("success"); }} title="Download an OpenType font file">
            <Icon name="download" />
            Export .otf
          </button>
        </div>
      </Show>
    </nav>
  );
}
