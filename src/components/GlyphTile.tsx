import { createMemo } from "solid-js";
import type { FontDoc } from "../types/font";
import { compileGlyph, contoursToD } from "../lib/compile";

/** A glyph drawn at a fixed vertical scale, centred in its box. */
export function GlyphSvg(props: { doc: FontDoc; char: string; pad?: number; minWidth?: number }) {
  const data = createMemo(() => {
    const g = compileGlyph(props.doc, props.char);
    const m = props.doc.metrics;
    const pad = props.pad ?? 80;
    const top = m.ascender + pad + 40;
    const bottom = m.descender - pad;
    const h = top - bottom;
    if (!g || !g.contours.length) return { d: "", vb: `0 ${-top} ${h} ${h}` };
    const width = Math.max(g.advance, props.minWidth ?? h * 0.86);
    const x0 = (g.advance - width) / 2;
    return { d: contoursToD(g.contours, g.dx, 0, 1), vb: `${x0} ${-top} ${width} ${h}` };
  });
  return (
    <svg viewBox={data().vb} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <path d={data().d} />
    </svg>
  );
}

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
