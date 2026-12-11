import { For, Show, createSignal, onCleanup, onMount } from "solid-js";
import { loadVersions, removeVersion, renameVersion, restoreVersion, snapshot, versions } from "../../lib/data/store";
import { setHistoryOpen } from "../../lib/app/ui-state";
import { clockTime, timeAgo } from "../../lib/app/format";
import { Icon } from "../ui/Icon";
import { Popover } from "../ui/Popover";
import { PreviewSvg } from "./PreviewSvg";

export function HistoryPanel() {
  const [confirmDel, setConfirmDel] = createSignal<string | null>(null);
  const [editing, setEditing] = createSignal<string | null>(null);
  const [busy, setBusy] = createSignal(false);
  let drawer!: HTMLElement;
  onMount(() => void loadVersions());

  // the page behind sits still while the drawer is open; closing hands focus back to the History button
  onMount(() => {
    const opener = document.activeElement;
    const behind = [...document.querySelectorAll<HTMLElement>(".app > .chrome, .app > .dock, .app > .surface")];
    for (const el of behind) el.inert = true;
    drawer.focus();
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !(e.target instanceof HTMLInputElement)) setHistoryOpen(false);
    };
    window.addEventListener("keydown", esc);
    onCleanup(() => {
      window.removeEventListener("keydown", esc);
      for (const el of behind) el.inert = false;
      const back = opener instanceof HTMLElement && opener !== document.body && opener.isConnected ? opener : document.querySelector<HTMLElement>("button[title='Versions of this font']");
      back?.focus();
    });
  });

  // One click saves; the new version's name is then selected, so typing renames it and anything else keeps it.
  const save = async () => {
    setBusy(true);
    const version = await snapshot();
    setBusy(false);
    if (version) setEditing(version.id);
  };

  return (
    <>
      <div class="drawer-scrim" onClick={() => setHistoryOpen(false)} />
      <aside
        ref={drawer}
        class="drawer"
        role="dialog"
        aria-label="Version history"
        tabIndex={-1}
      >
        <div class="drawer-head">
          <h2>History</h2>
          <button class="btn btn-primary btn-sm" disabled={busy()} onClick={() => void save()} title="Save a version (⇧⌘S)">
            <Icon name="save" /> Save version
          </button>
          <button class="btn btn-ghost btn-icon btn-sm" aria-label="Close history" onClick={() => setHistoryOpen(false)}>
            <Icon name="x" />
          </button>
        </div>
        <div class="drawer-list">
          <Show when={versions().length === 0}>
            <div class="empty" style={{ padding: "30px 10px" }}>No versions yet. <span class="kbd">⇧⌘S</span> saves one from anywhere.</div>
          </Show>
          <For each={versions()}>
            {(v) => {
              let trash!: HTMLButtonElement;
              return (
                <div class="ver">
                  <div class="ver-thumb"><PreviewSvg preview={v.preview} /></div>
                  <div style={{ "min-width": 0 }}>
                    <Show
                      when={editing() === v.id}
                      fallback={
                        <div class="ver-label" title="Double-click to rename" onDblClick={() => setEditing(v.id)}>{v.label}</div>
                      }
                    >
                      <input
                        class="input"
                        style={{ height: "26px", width: "100%" }}
                        value={v.label}
                        maxLength={80}
                        aria-label="Version name"
                        ref={(el) => queueMicrotask(() => el.select())}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") e.currentTarget.blur();
                          if (e.key === "Escape") setEditing(null);
                        }}
                        onBlur={(e) => {
                          const val = e.currentTarget.value.trim();
                          if (editing() === v.id && val && val !== v.label) void renameVersion(v, val);
                          setEditing(null);
                        }}
                      />
                    </Show>
                    <div class="ver-meta">
                      <span title={clockTime(v.createdAt)}>{timeAgo(v.createdAt)}</span>
                      <Show when={v.auto}><span class="tag">auto</span></Show>
                    </div>
                  </div>
                  <div class="ver-actions">
                    <button class="btn btn-sm" onClick={() => restoreVersion(v)} title="Make this the current state">Restore</button>
                    <button
                      ref={trash}
                      class="btn btn-ghost btn-icon btn-sm"
                      classList={{ "is-open": confirmDel() === v.id }}
                      aria-label={`Delete version ${v.label}`}
                      aria-haspopup="dialog"
                      aria-expanded={confirmDel() === v.id}
                      onClick={() => setConfirmDel(confirmDel() === v.id ? null : v.id)}
                    >
                      <Icon name="trash" />
                    </button>
                    <Show when={confirmDel() === v.id}>
                      <Popover
                        anchor={trash}
                        labelledby={`delv-${v.id}`}
                        onClose={() => setConfirmDel(null)}
                      >
                        <p id={`delv-${v.id}`} class="confirm-title">Delete “{v.label}”?</p>
                        <p class="confirm-sub">The font itself stays as it is.</p>
                        <div class="confirm-actions">
                          <button class="btn btn-sm" data-autofocus onClick={() => { setConfirmDel(null); trash.focus(); }}>Cancel</button>
                          <button class="btn btn-sm btn-destructive" onClick={() => { setConfirmDel(null); void removeVersion(v); }}>Delete</button>
                        </div>
                      </Popover>
                    </Show>
                  </div>
                </div>
              );
            }}
          </For>
        </div>
      </aside>
    </>
  );
}
