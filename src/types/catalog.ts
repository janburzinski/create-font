import type { Component, JSX } from "solid-js";

export type CatalogGroup = "Foundations" | "Primitives" | "Components";

/** One page of the design system at /design/<slug>. */
export interface CatalogPage {
  slug: string;
  title: string;
  group: CatalogGroup;
  summary: string;
  Page: Component;
}

/** Interaction states the playground can hold on, without a pointer or keyboard. */
export type ForcedState = "hover" | "focus" | "active";

export type PlaygroundValue = string | boolean;
export type PlaygroundValues = Record<string, PlaygroundValue>;

export type PlaygroundControl =
  | { kind: "choice"; key: string; label: string; options: { value: string; label: string }[] }
  | { kind: "toggle"; key: string; label: string }
  | { kind: "text"; key: string; label: string };

export interface PlaygroundProps {
  controls: PlaygroundControl[];
  initial: PlaygroundValues;
  /** states that can be forced on the elements matching target */
  states?: ForcedState[];
  /** CSS selector, inside the preview, for the elements forced states apply to */
  target?: string;
  render: (values: PlaygroundValues) => JSX.Element;
  code: (values: PlaygroundValues) => string;
}
