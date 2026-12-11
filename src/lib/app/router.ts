import { createSignal, startTransition } from "solid-js";
import type { Route, View } from "../../types/ui";

const VIEWS: readonly View[] = ["design", "glyphs", "write", "test"];

function parse(hash: string): Route {
  const [section, id, requestedView] = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (section === "sign-in") return { name: "sign-in" };
  if (section === "agents") return { name: "agents" };
  if (section === "sounds") return { name: "sounds" };
  if (section !== "f" || !id) return { name: "library" };
  return { name: "font", id, view: VIEWS.find((view) => view === requestedView) ?? "design" };
}

const [route, setRoute] = createSignal<Route>(parse(location.hash));
// Keep the current view visible until the next section's code is ready.
window.addEventListener("hashchange", () => void startTransition(() => setRoute(parse(location.hash))));

export { route };

const RETURN_KEY = "create:after-sign-in";

/** An account font someone was sent away from while signed out, to reopen after they sign in (as `account`, when known). */
export function rememberReturn(route: Route, account: string | null = null) {
  try { sessionStorage.setItem(RETURN_KEY, JSON.stringify({ href: hrefFor(route), account })); } catch { /* storage blocked: they land in the library */ }
}

export function takeReturn(account: string): Route | null {
  try {
    const raw = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    const saved = JSON.parse(raw ?? "null") as { href?: unknown; account?: unknown } | null;
    return typeof saved?.href === "string" && (!saved.account || saved.account === account) ? parse(saved.href) : null;
  } catch {
    return null;
  }
}

export function hrefFor(route: Route) {
  if (route.name === "library") return "#/";
  if (route.name === "sign-in") return "#/sign-in";
  if (route.name === "agents") return "#/agents";
  if (route.name === "sounds") return "#/sounds";
  return `#/f/${route.id}/${route.view}`;
}

export function navigate(route: Route) {
  const hash = hrefFor(route);
  if (location.hash !== hash) location.hash = hash;
  else void startTransition(() => setRoute(route));
}
