import { Match, Show, Switch, createEffect, on, onCleanup, onMount } from "solid-js";
import { route, navigate } from "./lib/router";
import { closeFont, dismissToast, doc, flushSave, fontId, loadError, loading, openFont, redo, toast, toasts, undo } from "./lib/store";
import { historyOpen, previewOpen, setHistoryOpen, setPreviewOpen, setSelectedChar } from "./lib/ui-state";
import { Preview } from "./components/Preview";
import { ChromeBar, TabBar } from "./components/TopBar";
import { HistoryPanel } from "./components/HistoryPanel";
import { Library } from "./views/Library";
import { DesignView } from "./views/DesignView";
import { GlyphsView } from "./views/GlyphsView";
import { WriteView } from "./views/WriteView";
import { TestView } from "./views/TestView";
import { For } from "solid-js";
import { installInterfaceSounds } from "./lib/sound";

export function App() {
  let lastId: string | null = null;
  createEffect(
    on(route, (r) => {
      if (r.name === "font" && r.id !== lastId) setSelectedChar("a");
      if (r.name !== "font" || r.id !== lastId) setPreviewOpen(false);
      lastId = r.name === "font" ? r.id : null;
      if (r.name === "font") void openFont(r.id);
      else {
        setHistoryOpen(false);
        if (fontId()) void closeFont();
      }
    }),
  );

  onMount(() => onCleanup(installInterfaceSounds()));

  onMount(() => {
    const kd = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod || route().name !== "font") return;
      const t = e.target as HTMLElement;
      const typing = t.tagName === "INPUT" || t.tagName === "TEXTAREA";
      if (e.key.toLowerCase() === "z" && !typing) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (e.key.toLowerCase() === "y" && !typing) {
        e.preventDefault();
        redo();
      } else if (e.key.toLowerCase() === "s") {
        e.preventDefault();
        void flushSave().then((ok) => toast(ok ? "Saved" : "Saved on this device, syncing when online"));
      }
    };
    window.addEventListener("keydown", kd);
    onCleanup(() => window.removeEventListener("keydown", kd));
  });

  return (
    <div class="app">
      <ChromeBar />
      <div class="surface">
      <TabBar />
      <main class="main">
        <Switch>
          <Match when={route().name === "library"}>
            <Library />
          </Match>
          <Match when={route().name === "font"}>
            <Show
              when={doc() && fontId()}
              fallback={
                <div class="center-fill">
                  <Show when={loadError()} fallback={<Show when={loading()}><div class="spinner" /></Show>}>
                    <div style={{ display: "grid", gap: "12px", "justify-items": "center" }}>
                      <span>{loadError()}</span>
                      <button class="btn" onClick={() => navigate({ name: "library" })}>Back to your fonts</button>
                    </div>
                  </Show>
                </div>
              }
            >
              <h1 class="sr-only">{doc()!.name}: {({ design: "design", glyphs: "glyphs", write: "write", test: "test" } as Record<string, string>)[(route() as { view: string }).view]}</h1>
              <Switch>
                <Match when={route().name === "font" && (route() as { view: string }).view === "design"}>
                  <DesignView doc={doc()!} fontId={fontId()!} />
                </Match>
                <Match when={(route() as { view: string }).view === "glyphs"}>
                  <GlyphsView doc={doc()!} />
                </Match>
                <Match when={(route() as { view: string }).view === "write"}>
                  <WriteView doc={doc()!} />
                </Match>
                <Match when={(route() as { view: string }).view === "test"}>
                  <TestView doc={doc()!} />
                </Match>
              </Switch>
            </Show>
          </Match>
        </Switch>
      </main>
      </div>
      <Show when={previewOpen() && route().name === "font" && doc()}>
        <Preview doc={doc()!} />
      </Show>
      <Show when={historyOpen() && route().name === "font" && doc()}>
        <HistoryPanel />
      </Show>
      <div class="toasts" role="status" aria-live="polite">
        <For each={toasts()}>
          {(t) => (
            <div class="toast" classList={{ error: t.tone === "error" }}>
              <span>{t.text}</span>
              <Show when={t.action}>
                <button class="btn btn-sm" onClick={() => { t.action!.run(); dismissToast(t.id); }}>{t.action!.label}</button>
              </Show>
              <button class="btn btn-ghost btn-icon btn-sm" aria-label="Dismiss" onClick={() => dismissToast(t.id)}>×</button>
            </div>
          )}
        </For>
      </div>
    </div>
  );
}
