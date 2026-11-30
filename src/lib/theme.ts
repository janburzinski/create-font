import { createSignal } from "solid-js";

export type ThemePref = "system" | "light" | "dark";
type Resolved = "light" | "dark";

const KEY = "create:theme";
const COLOR: Record<Resolved, string> = { dark: "#0a0a0a", light: "#f3f3f3" };
const systemLight = window.matchMedia("(prefers-color-scheme: light)");

function readPref(): ThemePref {
  const v = localStorage.getItem(KEY);
  return v === "light" || v === "dark" ? v : "system";
}

const [themePref, setPref] = createSignal<ThemePref>(readPref());
const [theme, setResolved] = createSignal<Resolved>("dark");
export { themePref, theme };

/** Puts the resolved theme on <html> (index.html does the same before the first paint). */
function apply() {
  const pref = themePref();
  const resolved: Resolved = pref === "system" ? (systemLight.matches ? "light" : "dark") : pref;
  document.documentElement.dataset.theme = resolved;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", COLOR[resolved]);
  setResolved(resolved);
}

let fadeTimer: number | undefined;
function fade() {
  const root = document.documentElement;
  root.classList.add("theme-switching");
  clearTimeout(fadeTimer);
  fadeTimer = window.setTimeout(() => root.classList.remove("theme-switching"), 260);
}

export function setThemePref(pref: ThemePref) {
  fade();
  if (pref === "system") localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, pref);
  setPref(pref);
  apply();
}

apply();
// follow the system while on "system", and keep other tabs in step
systemLight.addEventListener("change", () => {
  if (themePref() !== "system") return;
  fade();
  apply();
});
window.addEventListener("storage", (e) => {
  if (e.key !== KEY) return;
  setPref(readPref());
  apply();
});
