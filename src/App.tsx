import { ErrorBoundary, For, Match, Show, Suspense, Switch, createEffect, createMemo, createResource, createSignal, lazy, on, onCleanup, onMount } from "solid-js";
import { Dynamic } from "solid-js/web";
import { Account, ChromeBar, LibraryTabs } from "./components/AppChrome";
import { layout, pickerVisible } from "./variants/layout";
import { Dock, Rail } from "./variants/Shells";
import { VariantPicker } from "./variants/VariantPicker";
import { signOut } from "./lib/account";
import { forgetPreAccountData, session } from "./lib/auth";
import { route, navigate } from "./lib/router";
import { installInterfaceSounds } from "./lib/sound";
import { dismissToast, toast, toasts } from "./lib/toasts";
import { canDock, historyOpen, previewDocked, previewOpen, setHistoryOpen, setPreviewOpen, setSelectedChar } from "./lib/ui-state";
import { SignIn } from "./views/SignIn";

const Library = lazy(() => import("./views/Library").then(({ Library }) => ({ default: Library })));
const DesignView = lazy(() => import("./views/DesignView").then(({ DesignView }) => ({ default: DesignView })));
const GlyphsView = lazy(() => import("./views/GlyphsView").then(({ GlyphsView }) => ({ default: GlyphsView })));
const WriteView = lazy(() => import("./views/WriteView").then(({ WriteView }) => ({ default: WriteView })));
const TestView = lazy(() => import("./views/TestView").then(({ TestView }) => ({ default: TestView })));
const Preview = lazy(() => import("./components/Preview").then(({ Preview }) => ({ default: Preview })));
const HistoryPanel = lazy(() => import("./components/HistoryPanel").then(({ HistoryPanel }) => ({ default: HistoryPanel })));

const fontViews = { design: DesignView, glyphs: GlyphsView, write: WriteView, test: TestView };

async function loadEditor() {
  const [store, bar] = await Promise.all([import("./lib/store"), import("./components/TopBar")]);
  return { store, bar };
}

function preloadDesign() {
  void loadEditor().catch(() => {});
  void DesignView.preload().catch(() => {});
}

function LoadingView() {
  return <div class="center-fill"><div class="spinner" /></div>;
}

function UnavailableView() {
  return (
    <div class="center-fill">
      <div style={{ display: "grid", gap: "12px", "justify-items": "center" }}>
        <span>This view couldn't load.</span>
        <button class="btn" onClick={() => location.reload()}>Reload</button>
      </div>
    </div>
  );
}

export function App() {
  // a memo: session refreshes (e.g. on window focus) that keep the same account change nothing
  const userId = createMemo(() => session().data?.user.id ?? null);
  const [ready, setReady] = createSignal(false);
  const fontRoute = createMemo(() => {
    const current = route();
    return current.name === "font" ? current : undefined;
  });
  const [editor] = createResource<Awaited<ReturnType<typeof loadEditor>>, boolean>(
    () => ready() && !!fontRoute(),
    (_, { value }) => value ?? loadEditor(),
  );
  const activeEditor = () => editor.error ? undefined : editor.latest;
  const store = () => activeEditor()?.store;
  const doc = () => store()?.doc();
  const fontVisible = () => ready() && fontRoute() && doc();

  let lastUser: string | null = null;
  createEffect(
    on(userId, (id) => {
      setReady(false);
      // nothing of one account may show up for the next one
      store()?.dropFont();
      if (id && lastUser && id !== lastUser && fontRoute()) navigate({ name: "library" });
      if (id) lastUser = id;
      if (!id) return;
      forgetPreAccountData();
      setReady(true);
    }),
  );

  // Fetch the route's view alongside the editor store, before the font request finishes.
  createEffect(() => {
    const current = fontRoute();
    if (ready() && current) void fontViews[current.view].preload().catch(() => {});
  });

  let lastId: string | null = null;
  createEffect(
    on([fontRoute, ready, store], ([current, ok, state]) => {
      if (!ok) {
        lastId = null;
        setHistoryOpen(false);
        setPreviewOpen(false);
        if (state?.fontId()) void state.closeFont();
        return;
      }
      if (!state) return;
      if (current && current.id !== lastId) setSelectedChar("a");
      if (!current || current.id !== lastId) setPreviewOpen(false);
      lastId = current?.id ?? null;
      if (current) void state.openFont(current.id);
      else {
        setHistoryOpen(false);
        if (state.fontId()) void state.closeFont();
      }
    }),
  );

  const signOutFromLibrary = () => void signOut(async () => {
    const state = store();
    if (!state) return;
    await state.flushSave();
    state.dropFont();
  });

  onMount(() => onCleanup(installInterfaceSounds()));

  onMount(() => {
    const kd = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const state = store();
      if (!mod || !ready() || !fontRoute() || !state) return;
      const t = e.target as HTMLElement;
      const typing = t.tagName === "INPUT" || t.tagName === "TEXTAREA";
      if (e.key.toLowerCase() === "z" && !typing) {
        e.preventDefault();
        if (e.shiftKey) state.redo();
        else state.undo();
      } else if (e.key.toLowerCase() === "y" && !typing) {
        e.preventDefault();
        state.redo();
      } else if (e.key.toLowerCase() === "s") {
        e.preventDefault();
        void state.flushSave().then((ok) => toast(ok ? "Saved" : "Saved on this device, syncing when online"));
      }
    };
    window.addEventListener("keydown", kd);
    onCleanup(() => window.removeEventListener("keydown", kd));
  });

  return (
    <div class="app" data-layout={layout()}>
      <Show when={layout() === "rail" && ready()}>
        <Rail sections={activeEditor()?.bar.FontSections} inFont={!!fontVisible()} />
      </Show>
      <div class="app-col">
      <ChromeBar
        name={<Show when={fontVisible()}><Dynamic component={activeEditor()?.bar.FontName} /></Show>}
        center={
          layout() === "inline" && ready() && fontVisible() ? <Dynamic component={activeEditor()?.bar.FontSections} kind="segmented" /> : undefined
        }
        actions={
          <>
            <Show when={fontVisible()}><Dynamic component={activeEditor()?.bar.FontActions} /></Show>
            <Show when={layout() !== "current" && ready()}>
              <Show when={fontVisible()} fallback={<Account onSignOut={signOutFromLibrary} />}>
                <Dynamic component={activeEditor()?.bar.FontOutputs} />
              </Show>
            </Show>
          </>
        }
        settings={layout() !== "rail" || !ready()}
      />
      <div class="surface">
        <Show
          when={ready()}
          fallback={
            <main class="main">
              <Show when={!session().isPending && !userId()} fallback={<LoadingView />}>
                <SignIn />
              </Show>
            </main>
          }
        >
          <Show when={layout() === "current"}>
            <Show when={fontVisible()} fallback={<LibraryTabs onSignOut={signOutFromLibrary} />}>
              <Dynamic component={activeEditor()?.bar.FontTabs} />
            </Show>
          </Show>
          <div class="workspace">
            <main class="main">
              <ErrorBoundary fallback={<UnavailableView />}>
                <Suspense fallback={<LoadingView />}>
                  <Switch>
                    <Match when={!fontRoute()}>
                      <Library preloadFont={preloadDesign} />
                    </Match>
                    <Match when={editor.error}>
                      <UnavailableView />
                    </Match>
                    <Match when={fontRoute()}>
                      {(current) => (
                        <Show
                          when={doc() && store()?.fontId()}
                          fallback={
                            <Show when={store()?.loadError()} fallback={<LoadingView />}>
                              <div class="center-fill">
                                <div style={{ display: "grid", gap: "12px", "justify-items": "center" }}>
                                  <span>{store()?.loadError()}</span>
                                  <button class="btn" onClick={() => navigate({ name: "library" })}>Back to your fonts</button>
                                </div>
                              </div>
                            </Show>
                          }
                        >
                          <h1 class="sr-only">{doc()!.name}: {current().view}</h1>
                          <Dynamic component={fontViews[current().view]} doc={doc()!} fontId={store()!.fontId()!} />
                        </Show>
                      )}
                    </Match>
                  </Switch>
                </Suspense>
              </ErrorBoundary>
            </main>
            <Show when={previewDocked() && canDock() && fontVisible()}>
              <ErrorBoundary fallback={<UnavailableView />}>
                <Suspense><Preview doc={doc()!} docked /></Suspense>
              </ErrorBoundary>
            </Show>
          </div>
        </Show>
      </div>
      </div>
      <Show when={layout() === "dock" && ready() && fontVisible()}>
        <Dock sections={activeEditor()?.bar.FontSections} />
      </Show>
      <Show when={pickerVisible}>
        <VariantPicker />
      </Show>
      <Show when={previewOpen() && fontVisible()}>
        <ErrorBoundary fallback={<UnavailableView />}>
          <Suspense><Preview doc={doc()!} /></Suspense>
        </ErrorBoundary>
      </Show>
      <Show when={historyOpen() && fontVisible()}>
        <ErrorBoundary fallback={<UnavailableView />}>
          <Suspense><HistoryPanel /></Suspense>
        </ErrorBoundary>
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
