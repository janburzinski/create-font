import { createMemo, createSignal, onCleanup, onMount } from "solid-js";
import type { FontDoc } from "../../types/font";
import { compileGlyph, contoursToD } from "../../lib/glyphs/compile";

// One observer for every lazy tile: a tile compiles its glyph only while it's on screen (or near it).
const visibility = new WeakMap<Element, (visible: boolean) => void>();
let observer: IntersectionObserver | undefined;
function watch(el: Element, set: (visible: boolean) => void) {
  observer ??= new IntersectionObserver((entries) => {
    for (const entry of entries) visibility.get(entry.target)?.(entry.isIntersecting);
  }, { rootMargin: "300px" });
  visibility.set(el, set);
  observer.observe(el);
  return () => {
    observer?.unobserve(el);
    visibility.delete(el);
  };
}

/**
 * A glyph drawn at a fixed vertical scale, centred in its box. With `lazy`, a font-wide change
 * only recompiles the tiles in view; the rest catch up when they scroll in.
 */
export function GlyphSvg(props: { doc: FontDoc; char: string; pad?: number; minWidth?: number; lazy?: boolean }) {
  let svg!: SVGSVGElement;
  const [visible, setVisible] = createSignal(!props.lazy);
  onMount(() => {
    if (props.lazy) onCleanup(watch(svg, setVisible));
  });
  const shape = () => {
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
  };
  // off screen, a tile keeps what it last drew and doesn't read the document at all
  const data = createMemo<{ d: string; vb: string } | undefined>((last) => (visible() ? shape() : last));
  return (
    <svg ref={svg} viewBox={data()?.vb ?? "0 0 1 1"} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <path d={data()?.d ?? ""} />
    </svg>
  );
}
