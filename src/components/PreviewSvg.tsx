import { createMemo } from "solid-js";

export function PreviewSvg(props: { preview: string | null; class?: string }) {
  const p = createMemo(() => {
    if (!props.preview) return null;
    try {
      return JSON.parse(props.preview) as { d: string; w: number; t: number; b: number };
    } catch {
      return null;
    }
  });
  return (
    <>
      {p() ? (
        <svg class={props.class} viewBox={`-20 ${-p()!.t - 20} ${p()!.w + 40} ${p()!.t - p()!.b + 40}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
          <path d={p()!.d} fill="currentColor" />
        </svg>
      ) : (
        <span class="faint">No glyphs yet</span>
      )}
    </>
  );
}
