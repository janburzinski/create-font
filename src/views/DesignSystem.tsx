import { For, Show, Suspense, createEffect, createMemo, createSignal, lazy, on, onCleanup, onMount } from "solid-js";
import { Dynamic } from "solid-js/web";
import { GROUPS, PAGES } from "../components/catalog/registry";
import { Intro } from "../components/catalog/pages/intro";
import { Segmented } from "../components/ui/Segmented";
import { Icon } from "../components/ui/Icon";
import { Kbd } from "../components/ui/Kbd";
import { goTo, onPageLink, pageHref, slug } from "../lib/catalog/router";
import { installForcedStates } from "../lib/catalog/force-states";
import { setThemePref, theme, themePref } from "../lib/app/theme";
import { installInterfaceSounds } from "../lib/sound/sound";
import { loadSonner, toasterWanted } from "../lib/app/toasts";
import type { CatalogPage } from "../types/catalog";
import type { ThemePref } from "../types/ui";
import "../styles/catalog.css";

const Toaster = lazy(() => loadSonner().then(({ Toaster }) => ({ default: Toaster })));

function PageView(props: { page: CatalogPage }) {
  const at = () => PAGES.indexOf(props.page);
  const prev = () => PAGES[at() - 1];
  const next = () => PAGES[at() + 1];
  return (
    <article class="ds-page">
      <header class="ds-head">
        <span class="ds-eyebrow">{props.page.group}</span>
        <h1>{props.page.title}</h1>
        <p>{props.page.summary}</p>
      </header>
      <Dynamic component={props.page.Page} />
      <nav class="ds-pager" aria-label="More pages">
        <Show when={prev()}>
          {(p) => <a class="prev" href={pageHref(p().slug)} onClick={(e) => onPageLink(e, p().slug)}><span>Previous</span><b>{p().title}</b></a>}
        </Show>
        <Show when={next()}>
          {(p) => <a class="next" href={pageHref(p().slug)} onClick={(e) => onPageLink(e, p().slug)}><span>Next</span><b>{p().title}</b></a>}
        </Show>
      </nav>
    </article>
  );
}

/** The design system at /design: every component, with its variants and states. */
export function DesignSystem() {
  const [query, setQuery] = createSignal("");
  const [navOpen, setNavOpen] = createSignal(false);
  const page = createMemo(() => PAGES.find((p) => p.slug === slug()));
  const matches = createMemo(() => {
    const q = query().trim().toLowerCase();
    return q ? PAGES.filter((p) => `${p.title} ${p.group} ${p.summary}`.toLowerCase().includes(q)) : PAGES;
  });
  let search!: HTMLInputElement;
  let main!: HTMLElement;

  onMount(() => {
    installForcedStates();
    onCleanup(installInterfaceSounds());
    // "/" or ⌘K searches, unless typing somewhere
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable]");
      if ((e.key === "/" && !typing) || (e.key === "k" && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        setNavOpen(true);
        search.focus();
        search.select();
      }
    };
    window.addEventListener("keydown", key);
    onCleanup(() => window.removeEventListener("keydown", key));
  });

  createEffect(on(slug, () => {
    document.title = page() ? `${page()!.title} · create design system` : "create design system";
    main.scrollTop = 0;
    setNavOpen(false);
  }));

  const link = (to: string, title: string) => (
    <a class="ds-link" href={pageHref(to)} aria-current={slug() === to ? "page" : undefined} onClick={(e) => onPageLink(e, to)}>{title}</a>
  );

  return (
    <div class="ds" data-nav-open={navOpen()}>
      <a class="ds-skip" href="#ds-main" onClick={(e) => { e.preventDefault(); main.focus(); }}>Skip to content</a>
      <aside class="ds-side">
        <div class="ds-brand">
          <a class="wordmark" href="/">create</a>
          <span class="chrome-sep">/</span>
          <a class="ds-brand-page" href={pageHref("")} onClick={(e) => onPageLink(e, "")}>design</a>
          <button type="button" class="btn btn-ghost btn-sm btn-icon ds-nav-toggle" aria-expanded={navOpen()} aria-controls="ds-nav" aria-label={navOpen() ? "Close pages" : "Pages"} onClick={() => setNavOpen(!navOpen())}>
            <Icon name={navOpen() ? "x" : "menu"} />
          </button>
        </div>
        <div class="ds-search" role="search">
          <Icon name="search" />
          <input
            ref={search}
            class="input"
            type="search"
            placeholder="Search"
            aria-label="Search the design system"
            value={query()}
            onInput={(e) => setQuery(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && matches()[0]) { goTo(matches()[0].slug); setQuery(""); search.blur(); }
              else if (e.key === "Escape") { setQuery(""); search.blur(); }
            }}
          />
          <Show when={!query()}><Kbd>/</Kbd></Show>
        </div>
        <nav id="ds-nav" class="ds-nav" aria-label="Design system">
          <Show when={!query()}>
            <ul class="ds-group-list"><li>{link("", "Introduction")}</li></ul>
          </Show>
          <For each={GROUPS}>
            {(group) => (
              <Show when={matches().some((p) => p.group === group)}>
                <div class="ds-group">
                  <h2>{group}</h2>
                  <ul class="ds-group-list">
                    <For each={matches().filter((p) => p.group === group)}>{(p) => <li>{link(p.slug, p.title)}</li>}</For>
                  </ul>
                </div>
              </Show>
            )}
          </For>
          <Show when={!matches().length}><p class="ds-empty">Nothing matches “{query()}”.</p></Show>
        </nav>
        <div class="ds-side-foot">
          <Segmented<ThemePref>
            label="Theme"
            value={themePref()}
            onChange={setThemePref}
            options={[{ value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]}
          />
          <a class="btn btn-sm" href="/">Open create</a>
        </div>
      </aside>
      <main ref={main} id="ds-main" class="ds-main" tabIndex={-1}>
        <Show
          when={slug()}
          fallback={<Intro />}
        >
          <Show when={page()} keyed fallback={<div class="ds-page"><header class="ds-head"><h1>No page here</h1><p>There's no part of the design system called “{slug()}”. <a href={pageHref("")} onClick={(e) => onPageLink(e, "")}>See them all</a>.</p></header></div>}>
            {(p) => <PageView page={p} />}
          </Show>
        </Show>
      </main>
      <Show when={toasterWanted()}>
        <Suspense>
          <Toaster
            position="bottom-center"
            theme={theme()}
            offset={{ bottom: 20 }}
            mobileOffset={{ bottom: 16, left: 12, right: 12 }}
            gap={8}
            style={{ "--width": "min(400px, calc(100vw - 24px))" }}
            visibleToasts={3}
            closeButton
            containerAriaLabel="Notifications"
            icons={{ close: <Icon name="x" /> }}
            toastOptions={{ unstyled: true, closeButtonAriaLabel: "Dismiss", classes: { toast: "toast" } }}
          />
        </Suspense>
      </Show>
    </div>
  );
}
