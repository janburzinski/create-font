import { createSignal } from "solid-js";

/** The design system lives at /design and /design/<page>, served by the same app (the site falls back to index.html). */
const BASE = "/design";

const read = () => location.pathname.replace(/^\/design\/?/, "").replace(/\/+$/, "");

const [slug, setSlug] = createSignal(read());
window.addEventListener("popstate", () => setSlug(read()));
export { slug };

export const pageHref = (page: string) => (page ? `${BASE}/${page}` : BASE);

export function goTo(page: string) {
  if (page === slug()) return;
  history.pushState(null, "", pageHref(page));
  setSlug(page);
}

/** For links between pages: stays in the page, unless a modifier asks for a new tab or window. */
export function onPageLink(event: MouseEvent, page: string) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  goTo(page);
}
