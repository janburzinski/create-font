import { For, Show, createSignal, onMount } from "solid-js";
import type { VersionSummary } from "../types/font";
import { loadVersions, removeVersion, renameVersion, restoreVersion, snapshot, versions } from "../lib/store";
import { setHistoryOpen } from "../lib/ui-state";
import { clockTime, timeAgo } from "../lib/format";
import { Icon } from "./ui/Icon";
import { Popover } from "./ui/Popover";
import { PreviewSvg } from "./PreviewSvg";

export function HistoryPanel() {
  const [label, setLabel] = createSignal("");
  const [confirmDel, setConfirmDel] = createSignal<string | null>(null);
  const trash: Record<string, HTMLButtonElement> = {};
  const [editing, setEditing] = createSignal<string | null>(null);
  const [busy, setBusy] = createSignal(false);
  onMount(() => void loadVersions());

  const save = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    await snapshot(label().trim() || `Version ${versions().filter((v) => !v.auto).length + 1}`);
    setLabel("");
    setBusy(false);
  };

  return (
    <>
      <div class="drawer-scrim" onClick={() => setHistoryOpen(false)} />
      <aside class="drawer" aria-label="Version history">
        <div class="drawer-head">
          <div style={{ display: "flex", "align-items": "center", "justify-content": "space-between" }}>
            <h2>History</h2>
            <button class="btn btn-ghost btn-icon btn-sm" aria-label="Close history" onClick={() => setHistoryOpen(false)}>
              <Icon name="x" />
            </button>
          </div>
          <form style={{ display: "flex", gap: "8px" }} onSubmit={save}>
            <input class="input" style={{ flex: 1 }} placeholder="Name this version" value={label()} onInput={(e) => setLabel(e.currentTarget.value)} maxLength={80} />
            <button class="btn btn-primary" type="submit" disabled={busy()}>
              <Icon name="save" /> Save version
            </button>
          </form>
          <p class="help" style={{ margin: 0 }}>Every change saves on its own. Versions are checkpoints you can go back to; one is also taken every 10 minutes while you work.</p>
        </div>
        <div class="drawer-list">
          <div class="timeline-now">
            <span class="dot" /> Now
          </div>
          <Show when={versions().length === 0}>
            <div class="empty" style={{ padding: "30px 10px" }}>No versions yet. Save one before trying something bold.</div>
          </Show>
          <For each={versions()}>
            {(v: VersionSummary) => (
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
                    ref={(el) => (trash[v.id] = el)}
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
                      anchor={trash[v.id]}
                      labelledby={`delv-${v.id}`}
                      onClose={(refocus) => {
                        setConfirmDel(null);
                        if (refocus) trash[v.id]?.focus();
                      }}
                    >
                      <p id={`delv-${v.id}`} class="confirm-title">Delete “{v.label}”?</p>
                      <p class="confirm-sub">The font itself stays as it is.</p>
                      <div class="confirm-actions">
                        <button class="btn btn-sm" data-autofocus onClick={() => { setConfirmDel(null); trash[v.id]?.focus(); }}>Cancel</button>
                        <button class="btn btn-sm btn-destructive" onClick={() => { setConfirmDel(null); void removeVersion(v); }}>Delete</button>
                      </div>
                    </Popover>
                  </Show>
                </div>
              </div>
            )}
          </For>
        </div>
      </aside>
    </>
  );
}
