import { For, Show, createEffect, createSignal, on, onCleanup, onMount } from "solid-js";
import type { View } from "../../types/ui";
import { hrefFor } from "../../lib/app/router";
import { canRedo, canUndo, doc, isDeviceFont, keepAsNewFont, redo, resolveConflict, saveState, setName, undo, versions } from "../../lib/data/store";
import { canDock, historyOpen, previewDocked, setHistoryOpen, setPreviewDocked, setPreviewOpen } from "../../lib/app/ui-state";
import { Menu } from "../ui/Menu";
import { toast } from "../../lib/app/toasts";
import { Icon } from "../ui/Icon";
import { play } from "../../lib/sound/sound";

const SAVE_PROBLEM: Record<string, string> = {
  offline: "Offline · changes stay on this device",
  error: "Couldn't save · retrying",
};
const saveProblem = () => (isDeviceFont() && saveState() === "error" ? "Not saved in this browser" : SAVE_PROBLEM[saveState()]);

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
          title="Rename"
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
        <Show when={saveProblem()}>
          <span class="dot" />
          {saveProblem()}
        </Show>
        <Show when={saveState() === "conflict"}>
          <span class="dot" />
          Changed on another device
          <button class="btn btn-sm" onClick={() => void resolveConflict(false)} title="Throw away the changes on this device">Load latest</button>
          <button class="btn btn-sm" onClick={() => void resolveConflict(true)} title="Save this device's version; the other one stays in History">Keep mine</button>
        </Show>
        <Show when={saveState() === "deleted"}>
          <span class="dot" />
          Deleted on another device
          <button class="btn btn-sm" onClick={() => void keepAsNewFont()} title="Save what's open here as a new font">Keep as a new font</button>
        </Show>
      </span>
      <button class="btn btn-ghost btn-icon btn-sm chrome-lead" title="Undo (⌘Z)" aria-label="Undo" disabled={!canUndo()} onClick={undo}>
        <Icon name="undo" />
      </button>
      <button class="btn btn-ghost btn-icon btn-sm" title="Redo (⇧⌘Z)" aria-label="Redo" disabled={!canRedo()} onClick={redo}>
        <Icon name="redo" />
      </button>
      {/* versions live in an account, so the device font has none */}
      <Show when={!isDeviceFont()} fallback={
        <button class="btn btn-sm" aria-disabled="true" aria-label="History" title="Versions live in an account" onClick={() => toast("Versions live in an account. Sign in to keep this font there, with its history.", "info", { label: "Sign in", run: () => { location.hash = "#/sign-in"; } })}>
          <Icon name="history" />
          <span class="tab-label">History</span>
        </button>
      }>
        <button class="btn btn-sm" aria-pressed={historyOpen()} onClick={() => setHistoryOpen(!historyOpen())} aria-label={versions().length ? `History, ${versions().length} ${versions().length === 1 ? "version" : "versions"}` : "History"} title="Versions of this font">
          <Icon name="history" />
          <span class="tab-label">History</span>
          <Show when={versions().length}>
            <span class="mono faint">{versions().length}</span>
          </Show>
        </button>
      </Show>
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
  onCleanup(stop);
  return (
    <>
      <button
        ref={btn}
        class="btn btn-sm"
        classList={{ "is-on": previewDocked() && canDock() }}
        aria-haspopup="menu"
        aria-expanded={menu()}
        aria-label="Preview"
        title="See your font as finished type · right-click for more"
        onClick={() => {
          if (!held) setPreviewOpen(true);
          held = false;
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
          onClose={() => setMenu(false)}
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
export function FontDock(props: { id: string; view: View }) {
  let nav!: HTMLElement;
  const links = new Map<View, HTMLAnchorElement>();
  const [pill, setPill] = createSignal({ x: 0, width: 0, inkWidth: 0 });
  const [glide, setGlide] = createSignal(false);
  const measure = () => {
    const link = links.get(props.view);
    if (link) setPill({ x: link.offsetLeft, width: link.offsetWidth, inkWidth: nav.clientWidth });
  };
  createEffect(on(() => props.view, () => queueMicrotask(measure)));
  onMount(() => {
    measure();
    // The first position is painted without a slide.
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => setGlide(true)); });
    const observer = new ResizeObserver(measure);
    observer.observe(nav);
    for (const link of links.values()) observer.observe(link);
    onCleanup(() => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      links.clear();
    });
  });
  const contents = (section: (typeof VIEWS)[number]) => (
    <>
      <Icon name={section.icon} />
      <span class="section-label" aria-hidden="true">{section.label}</span>
    </>
  );
  return (
    <nav ref={nav} class="dock" aria-label="Sections">
      <Show when={pill().width}>
        {/* The highlight clips a recolored copy as it moves across the links. */}
        <span class="dock-pill" classList={{ glide: glide() }} aria-hidden="true" style={{ transform: `translateX(${pill().x}px)`, width: `${pill().width}px` }}>
          <span class="dock-ink" style={{ transform: `translateX(${-pill().x}px)`, width: `${pill().inkWidth}px` }}>
            <For each={VIEWS}>{(section) => <span class="section">{contents(section)}</span>}</For>
          </span>
        </span>
      </Show>
      <For each={VIEWS}>
        {(section) => (
          <a
            ref={(link) => { links.set(section.value, link); }}
            class="section"
            href={hrefFor({ name: "font", id: props.id, view: section.value })}
            title={section.title}
            aria-label={section.label}
            aria-current={props.view === section.value ? "page" : undefined}
          >
            {contents(section)}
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
      const { downloadFont } = await import("../../lib/export/download-font");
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
