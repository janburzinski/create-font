/** Pointer capture that tolerates pointers the browser no longer tracks. */
export function capture(el: Element | null | undefined, pointerId: number) {
  try {
    el?.setPointerCapture(pointerId);
  } catch {
    /* the pointer is already gone */
  }
}
