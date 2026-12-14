import { ErrorBoundary, Match, Show, Suspense, Switch, createEffect, createMemo, createResource, createSignal, lazy, on, onCleanup, onMount } from "solid-js";
import { Dynamic } from "solid-js/web";
import { ChromeBar } from "./components/chrome/AppChrome";
import { hasDeviceFont } from "./lib/data/device-font";
import { signOut } from "./lib/data/account";
import { accountId, forgetPreAccountData, session } from "./lib/data/auth";
import { forgetIdentity, identify, startAnalytics, trackPage } from "./lib/app/analytics";
import { navigate, rememberReturn, route, takeReturn } from "./lib/app/router";
import { installInterfaceSounds } from "./lib/sound/sound";
import { loadSonner, toast, toasterWanted, wantToaster } from "./lib/app/toasts";
import { linkAccount, tellOpenFont } from "./lib/agent/live-link";
import { setRequestAccount } from "./lib/data/api";
import { theme } from "./lib/app/theme";
import { Icon } from "./components/ui/Icon";
import { canDock, historyOpen, previewDocked, previewOpen, setHistoryOpen, setPreviewOpen, setSelectedChar } from "./lib/app/ui-state";
import { SignIn } from "./views/SignIn";
import { DEVICE_FONT_ID } from "./constants/device-font";

const Toaster = lazy(() => loadSonner().then(({ Toaster }) => ({ default: Toaster })));
const Library = lazy(() => import("./views/Library").then(({ Library }) => ({ default: Library })));
const DesignView = lazy(() => import("./views/DesignView").then(({ DesignView }) => ({ default: DesignView })));
const GlyphsView = lazy(() => import("./views/GlyphsView").then(({ GlyphsView }) => ({ default: GlyphsView })));
const WriteView = lazy(() => import("./views/WriteView").then(({ WriteView }) => ({ default: WriteView })));
const TestView = lazy(() => import("./views/TestView").then(({ TestView }) => ({ default: TestView })));
const Preview = lazy(() => import("./components/panels/Preview").then(({ Preview }) => ({ default: Preview })));
const AgentsView = lazy(() => import("./views/AgentsView").then(({ AgentsView }) => ({ default: AgentsView })));
const SoundLab = lazy(() => import("./views/SoundLab").then(({ SoundLab }) => ({ default: SoundLab })));
const HistoryPanel = lazy(() => import("./components/panels/HistoryPanel").then(({ HistoryPanel }) => ({ default: HistoryPanel })));

const fontViews = { design: DesignView, glyphs: GlyphsView, write: WriteView, test: TestView };

async function loadEditor() {
  const [store, bar] = await Promise.all([import("./lib/data/store"), import("./components/chrome/TopBar")]);
  return { store, bar };
}

function preloadDesign() {
  void loadEditor().catch(() => {});
  void DesignView.preload().catch(() => {});
}

function LoadingView() {
  return <div class="center-fill"><div class="spinner" /></div>;
}

function UnavailableView(props: { message?: string }) {
  return (
    <div class="center-fill">
      <div style={{ display: "grid", gap: "12px", "justify-items": "center" }}>
        <span>{props.message ?? "This view couldn't load."}</span>
        <Show when={props.message} fallback={<button class="btn" onClick={() => location.reload()}>Reload</button>}>
          <button class="btn" onClick={() => navigate({ name: "library" })}>Back to your fonts</button>
        </Show>
      </div>
    </div>
  );
}

export function App() {
  // A session refresh for the same account doesn't restart the workspace.
  const user = createMemo(accountId);
  const [workspaceAccount, setWorkspaceAccount] = createSignal<string | null>(null);
  const readyAccount = () => workspaceAccount() === user() ? workspaceAccount() : null;
  const fontRoute = createMemo(() => {
    const current = route();
    return current.name === "font" ? current : undefined;
  });
  const routeFontId = createMemo(() => fontRoute()?.id);
  /** Signed out: the editor still works, on one font kept in this browser. */
  const guest = createMemo(() => !session().isPending && !user());
  const signingIn = () => guest() && route().name === "sign-in";
  /** The Agents page and the Sound lab: open to everyone, and nothing opens behind them. */
  const onAgents = () => route().name === "agents" || route().name === "sounds";
  const targetFont = createMemo(() => readyAccount() ? routeFontId() : guest() && !signingIn() && !onAgents() ? DEVICE_FONT_ID : undefined);
  const workspace = createMemo(() => readyAccount() ?? (guest() && !signingIn() ? DEVICE_FONT_ID : null));
  const [editor] = createResource<Awaited<ReturnType<typeof loadEditor>>, boolean>(
    () => !!targetFont(),
    (_, { value }) => value ?? loadEditor(),
  );
  const activeEditor = () => editor.error ? undefined : editor.latest;
  const store = () => activeEditor()?.store;
  const font = createMemo(() => {
    const current = fontRoute();
    const loaded = activeEditor();
    if (!workspace() || !current || !loaded) return;
    const doc = loaded.store.doc();
    const id = loaded.store.fontId();
    if (doc && id) return { doc, id, view: current.view, bar: loaded.bar };
  });

  /** The account last signed in here: a font left on sign-out reopens only for that account. */
  let lastAccount: string | null = null;
  let signedOutAt = 0;
  // Without an account every address leads to the device font (or the sign-in page).
  createEffect(() => {
    if (!guest() || signingIn() || onAgents()) return;
    const current = fontRoute();
    if (current?.id === DEVICE_FONT_ID) return;
    if (current) rememberReturn(current, lastAccount);
    navigate({ name: "font", id: DEVICE_FONT_ID, view: current?.view ?? "design" });
  });
  // Signed in: the sign-in page and the device font's address lead to the account's fonts,
  // and a font made on this device before signing in moves into the account.
  // Agents connected over MCP work in this tab while you're signed in.
  createEffect(() => linkAccount(readyAccount()));
  // the account's font open here, so an agent can carry on with it after this tab closes
  createEffect(() => tellOpenFont(readyAccount() ? store()?.fontId() ?? null : null));
  createEffect(() => setRequestAccount(user() ?? null));
  // Analytics: one page view per section, and events tied to the account while signed in.
  onMount(startAnalytics);
  createEffect(on(route, (r) => trackPage(r.name, r.name === "font" ? r.view : undefined)));
  createEffect(on(user, (id, previous) => {
    if (id) {
      identify(id);
      lastAccount = id;
    } else if (previous) {
      forgetIdentity();
      // the session ended without signing out here (expired, or signed out elsewhere)
      if (Date.now() - signedOutAt > 10_000) toast("You were signed out. Sign in again to keep editing your fonts.", "info", { label: "Sign in", run: () => navigate({ name: "sign-in" }) });
    }
  }));
  // Signed in on the way to connecting an app: back to its consent page.
  createEffect(on(readyAccount, (id) => {
    const next = new URLSearchParams(location.search).get("next");
    if (id && next && /^\/authorize\?/.test(next)) location.replace(next);
  }));

  createEffect(on(readyAccount, (id) => {
    if (!id) return;
    const r = route();
    const back = takeReturn(id);
    const fromDevice = r.name === "sign-in" || (r.name === "font" && r.id === DEVICE_FONT_ID);
    const leave = () => { if (fromDevice) navigate(back ?? { name: "library" }); };
    if (!hasDeviceFont()) return leave();
    void loadEditor()
      .then(({ store }) => store.adoptDeviceFont())
      .then((adopted) => {
        if (readyAccount() !== id) return;
        if (adopted) navigate({ name: "font", id: adopted, view: r.name === "font" ? r.view : "design" });
        else leave();
      });
  }));
  // Already signed in, the sign-in page has nothing to offer.
  createEffect(on(route, (r) => {
    if (r.name === "sign-in" && readyAccount()) navigate({ name: "library" });
  }, { defer: true }));

  let lastUser: string | null = null;
  createEffect(on([user, routeFontId], ([id, target], previous) => {
    if (id !== previous?.[0]) setWorkspaceAccount(null);
    if (!id || id === workspaceAccount()) return;
    if (lastUser && id !== lastUser && target) {
      navigate({ name: "library" });
      return;
    }
    lastUser = id;
    forgetPreAccountData();
    setWorkspaceAccount(id);
  }));

  // One place for what's open: when the owner changes (sign-in, sign-out, another account) the old
  // document is released first, then the target opens, so the two can never race.
  createEffect(on([targetFont, store, user], ([id, state, owner], previous) => {
    if (previous && owner !== previous[2]) {
      state?.dropFont();
      setHistoryOpen(false);
    }
    if (id !== previous?.[0]) {
      setPreviewOpen(false);
      if (id) setSelectedChar("a");
    }
    if (id) void state?.openFont(id);
    else {
      setHistoryOpen(false);
      if (state?.fontId()) void state.closeFont();
    }
  }));

  // Fetch the requested section alongside the store and document.
  createEffect(() => {
    const current = fontRoute();
    if (workspace() && current) void fontViews[current.view].preload().catch(() => {});
  });

  let warmed = false;
  createEffect(on(() => !!font(), (visible) => {
    if (warmed || !visible) return;
    warmed = true;
    const prefetch = () => {
      for (const view of [...Object.values(fontViews), Preview, HistoryPanel]) void view.preload().catch(() => {});
    };
    if (window.requestIdleCallback) window.requestIdleCallback(prefetch);
    else window.setTimeout(prefetch, 600);
  }));

  async function signOutFromLibrary() {
    await store()?.closeFont();
    signedOutAt = Date.now();
    await signOut();
  }

  onMount(() => onCleanup(installInterfaceSounds()));
  // the toaster arrives once the page is idle, so the first toast doesn't wait for it
  onMount(() => {
    const idle = window.requestIdleCallback ?? ((run: () => void) => setTimeout(run, 1500));
    idle(wantToaster);
  });

  onMount(() => {
    const keydown = (event: KeyboardEvent) => {
      const state = store();
      if (!(event.metaKey || event.ctrlKey) || !targetFont() || !state) return;
      const key = event.key.toLowerCase();
      if (key === "s" && event.shiftKey) {
        event.preventDefault();
        if (state.isDeviceFont()) toast("Versions live in an account. Sign in to keep this font there, with its history.", "info", { label: "Sign in", run: () => navigate({ name: "sign-in" }) });
        else void state.snapshot();
        return;
      }
      if (key === "s") {
        event.preventDefault();
        void state.flushSave().then((ok) => {
          if (state.isDeviceFont()) toast(ok ? "Saved in this browser" : "Not saved: this browser's storage is full", ok ? "info" : "error");
          else if (ok) toast("Saved");
          else state.explainUnsaved();
        });
        return;
      }
      if (key !== "z" && key !== "y") return;
      // text fields keep their own undo; sliders and buttons undo the font
      const target = event.target;
      if (target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && !["range", "checkbox", "radio", "button"].includes(target.type))) return;
      event.preventDefault();
      if (key === "y" || event.shiftKey) state.redo();
      else state.undo();
    };
    window.addEventListener("keydown", keydown);
    onCleanup(() => window.removeEventListener("keydown", keydown));
  });

  return (
    <div class="app" classList={{ "has-dock": !!font() }}>
      <ChromeBar
        name={<Show when={font()?.bar} keyed>{(Bar) => <Bar.FontName />}</Show>}
        actions={
          <Show when={workspace()}>
            <Show when={font()?.bar} keyed>
              {(Bar) => <><Bar.FontActions /><Bar.FontOutputs /></>}
            </Show>
          </Show>
        }
        account={readyAccount() ? "signed-in" : guest() ? "guest" : "pending"}
        onSignOut={() => void signOutFromLibrary()}
      />
      {/* The keyboard reaches the sections before the canvas. */}
      <Show when={font()}>
        {(current) => {
          const Dock = current().bar.FontDock;
          return <Dock id={current().id} view={current().view} />;
        }}
      </Show>
      <div class="surface">
        <Show when={!onAgents()} fallback={
          <main class="main">
            <ErrorBoundary fallback={<UnavailableView />}>
              <Suspense fallback={<LoadingView />}>{route().name === "sounds" ? <SoundLab /> : <AgentsView />}</Suspense>
            </ErrorBoundary>
          </main>
        }>
        <Show
          when={workspace()}
          keyed
          fallback={
            <main class="main">
              <Show when={signingIn()} fallback={<LoadingView />}>
                <SignIn />
              </Show>
            </main>
          }
        >
          {(owner) => (
            <div class="workspace">
              <main class="main">
                <ErrorBoundary fallback={<UnavailableView />}>
                  <Suspense fallback={<LoadingView />}>
                    <Switch>
                      <Match when={!fontRoute() && readyAccount()}>
                        <Library accountId={owner} preloadFont={preloadDesign} />
                      </Match>
                      <Match when={editor.error}>
                        <UnavailableView />
                      </Match>
                      <Match when={font()}>
                        {(current) => (
                          <>
                            <h1 class="sr-only">{current().doc.name}: {current().view}</h1>
                            <Dynamic component={fontViews[current().view]} doc={current().doc} fontId={current().id} />
                          </>
                        )}
                      </Match>
                      <Match when={true}>
                        <Show when={store()?.loadError()} fallback={<LoadingView />}>
                          {(message) => <UnavailableView message={message()} />}
                        </Show>
                      </Match>
                    </Switch>
                  </Suspense>
                </ErrorBoundary>
              </main>
              <Show when={previewDocked() && canDock() && font()}>
                {(current) => (
                  <ErrorBoundary fallback={<UnavailableView />}>
                    <Suspense><Preview doc={current().doc} docked /></Suspense>
                  </ErrorBoundary>
                )}
              </Show>
            </div>
          )}
        </Show>
        </Show>
      </div>
      <Show when={previewOpen() && font()}>
        {(current) => (
          <ErrorBoundary fallback={<UnavailableView />}>
            <Suspense><Preview doc={current().doc} /></Suspense>
          </ErrorBoundary>
        )}
      </Show>
      <Show when={historyOpen() && font()?.id !== DEVICE_FONT_ID && font()}>
        <ErrorBoundary fallback={<UnavailableView />}>
          <Suspense><HistoryPanel /></Suspense>
        </ErrorBoundary>
      </Show>
      {/* Sonner handles stacking, motion, swipe and ⌥T; the toasts themselves wear our styles (app.css) */}
      <Show when={toasterWanted()}>
        <Suspense>
          <Toaster
        position="bottom-center"
        theme={theme()}
        offset={{ bottom: font() ? 70 : 20 }}
        mobileOffset={{ bottom: font() ? 70 : 16, left: 12, right: 12 }}
        gap={8}
        style={{ "--width": "min(400px, calc(100vw - 24px))" }}
        visibleToasts={3}
        closeButton
        containerAriaLabel="Notifications"
        icons={{ close: <Icon name="x" /> }}
        toastOptions={{
          unstyled: true,
          closeButtonAriaLabel: "Dismiss",
          classes: { toast: "toast" },
        }}
          />
        </Suspense>
      </Show>
    </div>
  );
}
