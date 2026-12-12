import { createEffect, createSignal, on } from "solid-js";
import type { Vec } from "../../types/font";
import { play } from "../sound/sound";
import type { Guide } from "../../types/glyphs";

/** Pointer capture that tolerates pointers the browser no longer tracks. */
export function capture(el: Element | null | undefined, pointerId: number) {
  try {
    el?.setPointerCapture(pointerId);
  } catch {
    /* the pointer is already gone */
  }
}

/** A key already handled, or meant for a field, menu or dialog rather than the canvas behind it. */
export function keyTakenElsewhere(e: KeyboardEvent) {
  const t = e.target;
  return e.defaultPrevented || (t instanceof HTMLElement && (t.isContentEditable || !!t.closest("input, textarea, select, dialog, [role=menu], [role=dialog]")));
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
    // sliding along a stroke it snapped to is one snap, not a new one at every step
    const key = (list: Guide[] = []) => list.map((g) => g.axis === "ray" ? "" : g.axis === "point" ? (g.on === "path" ? `path${g.path}` : `node${g.x},${g.y}`) : g.axis + g.at).filter(Boolean).join("|");
    // the line Shift locks to isn't a snap
    if (key(next) && key(next) !== key(previous)) play("snap");
  }, { defer: true }));
  return [guides, setGuides] as const;
}
