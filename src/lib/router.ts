import { createSignal, startTransition } from "solid-js";
import type { Route, View } from "../types/ui";

const VIEWS: readonly View[] = ["design", "glyphs", "write", "test"];

function parse(hash: string): Route {
  const [section, id, requestedView] = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (section !== "f" || !id) return { name: "library" };
  return { name: "font", id, view: VIEWS.find((view) => view === requestedView) ?? "design" };
}

const [route, setRoute] = createSignal<Route>(parse(location.hash));
// Keep the current view visible until the next section's code is ready.
window.addEventListener("hashchange", () => void startTransition(() => setRoute(parse(location.hash))));

export { route };

export function hrefFor(route: Route) {
  return route.name === "library" ? "#/" : `#/f/${route.id}/${route.view}`;
}

export function navigate(route: Route) {
  const hash = hrefFor(route);
  if (location.hash !== hash) location.hash = hash;
  else void startTransition(() => setRoute(route));
}
