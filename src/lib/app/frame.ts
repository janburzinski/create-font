import { onCleanup } from "solid-js";

/** Keep the latest drag sample and apply it before paint or on pointer-up. */
export function frameUpdate<T>(apply: (value: T) => void) {
  let frame: number | undefined;
  let pending: T;

  const cancel = () => {
    if (frame === undefined) return;
    cancelAnimationFrame(frame);
    frame = undefined;
  };
  const flush = () => {
    if (frame === undefined) return;
    cancel();
    apply(pending);
  };
  const schedule = (value: T) => {
    pending = value;
    frame ??= requestAnimationFrame(flush);
  };
  onCleanup(cancel);
  return { schedule, flush, cancel };
}
