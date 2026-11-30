import { createSignal, startTransition } from "solid-js";
import type { Route, View } from "../types/ui";

const VIEWS: View[] = ["design", "glyphs", "write", "test"];

function parse(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (parts[0] === "f" && parts[1]) {
    const view = (VIEWS as string[]).includes(parts[2]) ? (parts[2] as View) : "design";
    return { name: "font", id: parts[1], view };
  }
  return { name: "library" };
}

const [route, setRoute] = createSignal<Route>(parse(location.hash));
// a transition: the current view stays on screen until the next one has loaded, instead of a spinner
window.addEventListener("hashchange", () => void startTransition(() => setRoute(parse(location.hash))));

export { route };

export function navigate(r: Route) {
  const hash = r.name === "library" ? "#/" : `#/f/${r.id}/${r.view}`;
  if (location.hash !== hash) location.hash = hash;
  else void startTransition(() => setRoute(r));
}
