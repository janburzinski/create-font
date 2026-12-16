import type { JSX } from "solid-js";

/** A short value in mono, like a code point or a multiplier. */
export function Chip(props: { children: JSX.Element }) {
  return <span class="chip">{props.children}</span>;
}
