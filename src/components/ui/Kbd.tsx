import type { JSX } from "solid-js";

/** A key, for shortcuts in help text and hints. */
export function Kbd(props: { children: JSX.Element }) {
  return <kbd class="kbd">{props.children}</kbd>;
}
