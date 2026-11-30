import { Match, Show, Switch, createEffect, createMemo, createSignal, on, onCleanup, onMount } from "solid-js";
import { route, navigate } from "./lib/router";
import { closeFont, dismissToast, dropFont, doc, flushSave, fontId, loadError, loading, openFont, redo, toast, toasts, undo } from "./lib/store";
import { canDock, historyOpen, previewDocked, previewOpen, setHistoryOpen, setPreviewOpen, setSelectedChar } from "./lib/ui-state";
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
import { forgetPreAccountData, session } from "./lib/auth";
import { SignIn } from "./views/SignIn";

export function App() {
  // a memo: session refreshes (e.g. on window focus) that keep the same account change nothing
  const userId = createMemo(() => session().data?.user.id ?? null);
  const [ready, setReady] = createSignal(false);
  let lastUser: string | null = null;
  createEffect(
    on(userId, (id) => {
      setReady(false);
      // nothing of one account may show up for the next one
      dropFont();
      if (id && lastUser && id !== lastUser && route().name === "font") navigate({ name: "library" });
      if (id) lastUser = id;
      if (!id) return;
      forgetPreAccountData();
      setReady(true);
    }),
  );

  let lastId: string | null = null;
  createEffect(
    on([route, ready], ([r, ok]) => {
      if (!ok) {
        lastId = null;
        setHistoryOpen(false);
        setPreviewOpen(false);
        if (fontId()) void closeFont();
        return;
      }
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
      if (!mod || !ready() || route().name !== "font") return;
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
      <Show
        when={ready()}
        fallback={
          <main class="main">
            <Show when={!session().isPending && !userId()} fallback={<div class="center-fill"><div class="spinner" /></div>}>
              <SignIn />
            </Show>
          </main>
        }
      >
      <TabBar />
      <div class="workspace">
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
      <Show when={previewDocked() && canDock() && route().name === "font" && doc()}>
        <Preview doc={doc()!} docked />
      </Show>
      </div>
      </Show>
      </div>
      <Show when={ready() && previewOpen() && route().name === "font" && doc()}>
        <Preview doc={doc()!} />
      </Show>
      <Show when={ready() && historyOpen() && route().name === "font" && doc()}>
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
