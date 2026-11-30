import { createSignal } from "solid-js";

/** Top-bar variants under evaluation. Delete this folder once one is promoted. */
export const LAYOUTS = [
  { value: "current", label: "Current" },
  { value: "inline", label: "Inline" },
  { value: "rail", label: "Rail" },
  { value: "dock", label: "Dock" },
] as const;
export type Layout = (typeof LAYOUTS)[number]["value"];

const read = (): Layout => {
  const v = new URLSearchParams(location.search).get("variant");
  return LAYOUTS.some((l) => l.value === v) ? (v as Layout) : "current";
};

const [layout, setLayoutSignal] = createSignal<Layout>(read());
export { layout };
/** the picker only shows when a variant link is opened, or while developing */
export const pickerVisible = new URLSearchParams(location.search).has("variant") || import.meta.env.DEV;

export function setLayout(next: Layout) {
  const url = new URL(location.href);
  url.searchParams.set("variant", next);
  history.replaceState(history.state, "", url);
  setLayoutSignal(next);
}
