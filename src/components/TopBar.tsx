import { For, Show, createEffect, createSignal, on, onCleanup, onMount } from "solid-js";
import type { View } from "../types/ui";
import { route } from "../lib/router";
import { canRedo, canUndo, doc, fontId, keepLocalCopy, redo, saveState, setName, takeServerCopy, undo, versions } from "../lib/store";
import { canDock, historyOpen, previewDocked, setHistoryOpen, setPreviewDocked, setPreviewOpen } from "../lib/ui-state";
import { Menu } from "./ui/Menu";
import { toast } from "../lib/toasts";
import { Icon } from "./ui/Icon";
import { play } from "../lib/sound";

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

/** The font's name, editable in place; the box grows and shrinks with the text as you type. */
export function FontName() {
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
    <>
      <span class="chrome-sep">/</span>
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
    </>
  );
}

export function FontActions() {
  return (
    <>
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
    </>
  );
}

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

/** Design / Glyphs / Write / Test, in a capsule floating at the bottom of the window. */
export function FontDock() {
  const current = () => (route() as { view?: View }).view;
  let nav!: HTMLElement;
  const [pill, setPill] = createSignal<{ x: number; w: number } | null>(null);
  const [glide, setGlide] = createSignal(false);
  const measure = () => {
    const a = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (a) setPill({ x: a.offsetLeft, w: a.offsetWidth });
  };
  createEffect(on(current, () => queueMicrotask(measure)));
  onMount(() => {
    measure();
    // no slide on first paint, only between sections
    requestAnimationFrame(() => requestAnimationFrame(() => setGlide(true)));
    const ro = new ResizeObserver(measure);
    ro.observe(nav);
    onCleanup(() => ro.disconnect());
  });
  return (
    <nav ref={nav} class="dock" aria-label="Sections">
      <Show when={pill()}>
        {/* the highlight carries a dark copy of the labels, so text flips colour exactly where it passes */}
        <span class="dock-pill" classList={{ glide: glide() }} aria-hidden="true" style={{ transform: `translateX(${pill()!.x}px)`, width: `${pill()!.w}px` }}>
          <span class="dock-ink" style={{ transform: `translateX(${-pill()!.x}px)`, width: `${nav.clientWidth}px` }}>
            <For each={VIEWS}>
              {(v) => (
                <span class="section">
                  <Icon name={v.icon} />
                  <span class="section-label">{v.label}</span>
                </span>
              )}
            </For>
          </span>
        </span>
      </Show>
      <For each={VIEWS}>
        {(v) => (
          <a class="section" href={`#/f/${fontId()}/${v.value}`} title={v.title} aria-label={v.label} aria-current={current() === v.value ? "page" : undefined}>
            <Icon name={v.icon} />
            <span class="section-label" aria-hidden="true">{v.label}</span>
          </a>
        )}
      </For>
    </nav>
  );
}

/** Preview and export: what comes out of the font. */
export function FontOutputs() {
  const exportFont = async () => {
    const current = doc();
    if (!current) return;
    try {
      const { downloadFont } = await import("../lib/otf");
      downloadFont(current);
      play("success");
    } catch {
      toast("Could not export the font.", "error");
    }
  };
  return (
    <>
      <PreviewButton />
      <button class="btn btn-primary btn-sm" data-silent onClick={exportFont} aria-label="Export .otf" title="Download an OpenType font file">
        <Icon name="download" />
        <span class="out-label">Export .otf</span>
      </button>
    </>
  );
}
