import { createEffect, createSignal, on } from "solid-js";
import type { Vec } from "../types/font";
import { play } from "./sound";
import type { Guide } from "./transform";

/** Pointer capture that tolerates pointers the browser no longer tracks. */
export function capture(el: Element | null | undefined, pointerId: number) {
  try {
    el?.setPointerCapture(pointerId);
  } catch {
    /* the pointer is already gone */
  }
}

/** Screen moves are measured in pixels; font space is scaled and y-up. */
export function dragDelta(origin: Vec, point: Vec, scale: number): Vec {
  return [(point[0] - origin[0]) / scale, -(point[1] - origin[1]) / scale];
}

export function lockDragAxis([dx, dy]: Vec): Vec {
  return Math.abs(dx) > Math.abs(dy) ? [dx, 0] : [0, dy];
}

/** Sound on a newly caught guide, never on a repeated sample or release. */
export function createSnapGuides() {
  const [guides, setGuides] = createSignal<Guide[]>([]);
  createEffect(on(guides, (next, previous) => {
    const key = (list: Guide[] = []) => list.map((g) => g.axis + g.at).join("|");
    if (next.length && key(next) !== key(previous)) play("snap");
  }, { defer: true }));
  return [guides, setGuides] as const;
}
