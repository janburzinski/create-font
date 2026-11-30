import { batch, For, Index, Show, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import { capture } from "../lib/pointer";
import { frameUpdate } from "../lib/frame";
import type { FontDoc, GlyphPath, Metrics } from "../types/font";
import { METRIC_SPECS } from "../constants/defaults";
import { contoursToD, layoutText, materialize, skeletonToD, MISSING_ADVANCE } from "../lib/compile";
import { inverseDelta } from "../lib/geometry";
import { commit, editPaths, mutate, setMetric, setSample } from "../lib/store";
import { setSelectedChar } from "../lib/ui-state";
import { navigate } from "../lib/router";
import { Icon } from "./ui/Icon";
import { HANDLES, boxMap, dragBox, mapPaths, metricCands, type Guide, type Handle, type SnapSet } from "../lib/transform";
import type { Bounds, Glyph } from "../types/font";
import { play } from "../lib/sound";
import { createEffect, on } from "solid-js";

interface Xform {
  char: string;
  idx: number;
  handle: Handle;
  startX: number;
  startY: number;
  base: GlyphPath[];
  box0: Bounds;
  inset: number;
  snap: SnapSet;
}

/** dragging a whole letter: sideways changes its spacing, up and down moves its outline */
interface Move {
  char: string;
  idx: number;
  startX: number;
  startY: number;
  lsb0: number;
  rsb0: number;
  box0: Bounds;
  moved: boolean;
  /** the letter as it was when the drag began; every move is measured from it */
  g0: Glyph;
  base: GlyphPath[];
}

interface Drag {
  kind: "node" | "hi" | "ho" | "metric";
  char?: string;
  p?: number;
  n?: number;
  key?: keyof Metrics;
  startX: number;
  startY: number;
  base?: GlyphPath[];
  startVal?: number;
}

const METRIC_LINES: { key: keyof Metrics; label: string }[] = [
  { key: "ascender", label: "ascender" },
  { key: "capHeight", label: "cap height" },
  { key: "xHeight", label: "x-height" },
  { key: "descender", label: "descender" },
];

const strokeLines = new WeakMap<GlyphPath[], string>();

export function Stage(props: { doc: FontDoc; fontId: string }) {
  let host!: HTMLDivElement;
  const [size, setSize] = createSignal({ w: 800, h: 400 });
  const [points, setPoints] = createSignal(true);
  const [solid, setSolid] = createSignal(false);
  const [drag, setDrag] = createSignal<Drag | null>(null);
  const [hoverIdx, setHoverIdx] = createSignal<number | null>(null);
  const [selIdx, setSelIdx] = createSignal<number | null>(null);
  const [xf, setXf] = createSignal<Xform | null>(null);
  const [mv, setMv] = createSignal<Move | null>(null);
  const [guides, setGuides] = createSignal<Guide[]>([]);
  /** the selected letter carries the resize box */
  const boxIdx = () => xf()?.idx ?? mv()?.idx ?? selIdx();
  createEffect(on(guides, (gs, prev) => {
    const key = (l?: Guide[]) => (l ?? []).map((g) => g.axis + g.at).join("|");
    if (gs.length && key(gs) !== key(prev)) play("snap");
  }, { defer: true }));

  onMount(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(host);
    const kd = (e: KeyboardEvent) => onKey(e);
    window.addEventListener("keydown", kd);
    onCleanup(() => {
      ro.disconnect();
      window.removeEventListener("keydown", kd);
    });
  });

  // a memo, so edits that keep the same text don't count as a change
  const text = createMemo(() => props.doc.sample || "Handgloves");
  const layout = createMemo(() => layoutText(props.doc, text()));
  const metrics = createMemo(() => props.doc.metrics);
  const width = createMemo(() => Math.max(layout().width, 200));
  const view = createMemo(() => {
    const { w, h } = size();
    const m = metrics();
    const top = Math.max(m.ascender, m.capHeight) + 140;
    const bottom = m.descender - 60;
    const padL = 120, padR = 40, padT = 84, padB = 34;
    const wUnits = width();
    const s = Math.max(0.02, Math.min((w - padL - padR) / wUnits, (h - padT - padB) / (top - bottom)));
    const ox = padL + (w - padL - padR - wUnits * s) / 2;
    const oy = padT + top * s + (h - padT - padB - (top - bottom) * s) / 2;
    return { s, ox, oy };
  });
  createEffect(on(text, () => setSelIdx(null), { defer: true }));
  const Y = (y: number) => view().oy - y * view().s;
  const X = (x: number) => view().ox + x * view().s;

  const startDrag = (e: PointerEvent, d: Omit<Drag, "startX" | "startY">) => {
    e.preventDefault();
    e.stopPropagation();
    capture(host, e.pointerId);
    setDrag({ ...d, startX: e.clientX, startY: e.clientY });
  };

  const startXform = (e: PointerEvent, idx: number, handle: Handle) => {
    const it = layout().items[idx];
    const g = it?.glyph;
    if (!g || !g.bounds) return;
    e.preventDefault();
    e.stopPropagation();
    capture(host, e.pointerId);
    const gl = props.doc.glyphs[it.char];
    const base = gl?.mode === "custom" ? gl.paths : materialize(props.doc, it.char);
    const strokes = g.skeleton.some((p) => p.kind === "stroke");
    setXf({
      char: it.char, idx, handle, startX: e.clientX, startY: e.clientY, base, box0: g.bounds,
      inset: strokes ? props.doc.params.weight / 2 : 0,
      snap: { xs: [], ys: metricCands(props.doc), threshold: 8 / view().s },
    });
  };

  const startMove = (e: PointerEvent, idx: number) => {
    const it = layout().items[idx];
    const g = it?.glyph;
    const gl = props.doc.glyphs[it?.char];
    if (!g || !g.bounds || !gl) return;
    e.preventDefault();
    e.stopPropagation();
    capture(host, e.pointerId);
    setSelIdx(idx);
    const base = gl.mode === "custom" ? gl.paths : materialize(props.doc, it.char);
    setMv({ char: it.char, idx, startX: e.clientX, startY: e.clientY, lsb0: gl.lsb, rsb0: gl.rsb, box0: g.bounds, moved: false, g0: gl, base });
  };

  /** New spacing and vertical offset for a letter; only a vertical move touches its outline. */
  const placeLetter = (char: string, lsb: number, rsb: number, dy: number, transient: boolean, from?: { g0: Glyph; base: GlyphPath[] }) => {
    mutate((d) => {
      const g0 = from?.g0 ?? d.glyphs[char];
      if (!g0) return d;
      let next: Glyph = { ...g0, lsb, rsb };
      if (dy) {
        const base = from?.base ?? (g0.mode === "custom" ? g0.paths : materialize(d, char));
        const paths = mapPaths(base, () => true, ([x, y]) => [x, y + dy], d.params);
        next = { ...next, mode: "custom", source: g0.mode === "custom" ? g0.source : "edit", paths };
      }
      return { ...d, glyphs: { ...d.glyphs, [char]: next } };
    }, { transient });
  };

  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    const idx = selIdx();
    if (idx == null) return;
    if (e.key === "Escape") return setSelIdx(null);
    const it = layout().items[idx];
    const gl = it && props.doc.glyphs[it.char];
    if (!gl || !e.key.startsWith("Arrow") || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    const step = e.shiftKey ? 25 : 5;
    if (e.key === "ArrowLeft") placeLetter(it.char, gl.lsb - step, gl.rsb + step, 0, false);
    else if (e.key === "ArrowRight") placeLetter(it.char, gl.lsb + step, gl.rsb - step, 0, false);
    else placeLetter(it.char, gl.lsb, gl.rsb, e.key === "ArrowUp" ? step : -step, false);
  };

  const onMove = (e: PointerEvent) => {
    const m = mv();
    if (m) {
      const s = view().s;
      let dxPx = e.clientX - m.startX;
      let dyPx = e.clientY - m.startY;
      if (!m.moved && Math.hypot(dxPx, dyPx) < 3) return;
      if (!m.moved) setMv({ ...m, moved: true });
      // a mostly sideways drag stays on the line, and the other way round
      if (e.shiftKey) Math.abs(dxPx) > Math.abs(dyPx) ? (dyPx = 0) : (dxPx = 0);
      if (Math.abs(dyPx) < 8) dyPx = 0;
      if (Math.abs(dxPx) < 4) dxPx = 0;
      const gs: Guide[] = [];
      // sideways: the letter moves inside its own space, so only it shifts
      let off = dxPx / s;
      const even = (m.rsb0 - m.lsb0) / 2;
      if (dxPx && Math.abs(off - even) * s < 7) {
        off = even;
        gs.push({ axis: "x", at: 0, label: "even spacing" });
      }
      off = Math.round(off);
      // up and down: the outline moves and snaps to the guide lines
      let dy = 0;
      if (dyPx) {
        const r = dragBox(m.box0, "move", 0, -dyPx / s, { shift: false, fromCenter: false }, { xs: [], ys: metricCands(props.doc), threshold: 8 / s });
        dy = Math.round(r.box.minY - m.box0.minY);
        gs.push(...r.guides.filter((g) => g.axis === "y"));
      }
      setGuides(gs);
      placeLetter(m.char, m.lsb0 + off, m.rsb0 - off, dy, true, m);
      return;
    }
    const x = xf();
    if (x) {
      const s = view().s;
      const { box, guides: gs } = dragBox(x.box0, x.handle, (e.clientX - x.startX) / s, -(e.clientY - x.startY) / s, { shift: e.shiftKey, fromCenter: e.altKey }, x.snap);
      setGuides(gs);
      const next = mapPaths(x.base, () => true, boxMap(x.box0, box, x.inset), props.doc.params);
      editPaths(x.char, () => next, "edit", { transient: true });
      return;
    }
    const d = drag();
    if (!d) return;
    const s = view().s;
    const dx = (e.clientX - d.startX) / s;
    const dy = -(e.clientY - d.startY) / s;
    if (d.kind === "metric" && d.key) {
      const spec = METRIC_SPECS.find((m) => m.key === d.key)!;
      const v = Math.round(Math.max(spec.min, Math.min(spec.max, d.startVal! + dy)));
      setMetric(d.key, v, { transient: true });
      return;
    }
    if (!d.base || d.char == null || d.p == null || d.n == null) return;
    const [sx, sy] = inverseDelta(props.doc.params, dx, dy);
    const base = d.base;
    const next = base.map((path, pi) => {
      if (pi !== d.p) return path;
      return {
        ...path,
        nodes: path.nodes.map((node, ni) => {
          if (ni !== d.n) return node;
          if (d.kind === "node") return { ...node, x: Math.round(node.x + sx), y: Math.round(node.y + sy) };
          const key = d.kind as "hi" | "ho";
          const h = node[key] ?? [0, 0];
          const nh: [number, number] = [Math.round(h[0] + sx), Math.round(h[1] + sy)];
          const other = key === "hi" ? "ho" : "hi";
          const out = { ...node, [key]: nh };
          const o = node[other];
          if (o && node.corner !== true) {
            const l = Math.hypot(o[0], o[1]);
            const nl = Math.hypot(nh[0], nh[1]) || 1;
            out[other] = [Math.round((-nh[0] / nl) * l), Math.round((-nh[1] / nl) * l)];
          }
          return out;
        }),
      };
    });
    editPaths(d.char, () => next, "edit", { transient: true });
  };
  const moves = frameUpdate((e: PointerEvent) => batch(() => onMove(e)));
  const onUp = () => {
    moves.flush();
    if (mv()) {
      setMv(null);
      setGuides([]);
      commit();
      return;
    }
    if (xf()) {
      setXf(null);
      setGuides([]);
      commit();
      return;
    }
    if (!drag()) return;
    setDrag(null);
    commit();
  };

  const nodeDown = (e: PointerEvent, char: string, p: number, n: number, kind: "node" | "hi" | "ho") => {
    const d = props.doc;
    const g = d.glyphs[char];
    const base = g?.mode === "custom" ? g.paths : materialize(d, char);
    startDrag(e, { kind, char, p, n, base });
  };

  const openGlyph = (char: string) => {
    if (char === " ") return;
    setSelectedChar(char);
    navigate({ name: "font", id: props.fontId, view: "glyphs" });
  };

  /** Label positions, pushed apart so they never overlap. */
  const labelYs = createMemo(() => {
    const m = metrics();
    const all = [...METRIC_LINES.map((l) => ({ key: l.key as string, y: Y(m[l.key]) - 5 })), { key: "baseline", y: Y(0) - 5 }].sort((a, b) => a.y - b.y);
    const out: Record<string, number> = {};
    let prev = -Infinity;
    for (const l of all) {
      const y = Math.max(l.y, prev + 13);
      out[l.key] = y;
      prev = y;
    }
    return out;
  });

  const pointIndices = createMemo(() => {
    const seen = new Set([" "]);
    const indices: number[] = [];
    layout().items.forEach((it, i) => {
      if (!it.glyph || seen.has(it.char)) return;
      seen.add(it.char);
      indices.push(i);
    });
    return indices;
  });
  const stageSkeletonD = (paths: GlyphPath[]) => {
    const cached = strokeLines.get(paths);
    if (cached !== undefined) return cached;
    const d = skeletonToD(paths.filter((p) => p.kind === "stroke"));
    strokeLines.set(paths, d);
    return d;
  };

  return (
    <div
      ref={host}
      class="stage"
      classList={{ dragging: !!drag() || !!xf() || !!mv()?.moved }}
      onPointerDown={(e) => {
        // a press on empty canvas lets go of the selection
        if (e.target === e.currentTarget || (e.target as Element).tagName === "svg") setSelIdx(null);
      }}
      onPointerMove={(e) => {
        if (mv() || xf() || drag()) moves.schedule(e);
      }}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      <div class="stage-bar">
      <div class="stage-sample">
        <input
          class="input"
          aria-label="Sample text"
          value={props.doc.sample}
          maxLength={40}
          onInput={(e) => setSample(e.currentTarget.value)}
          placeholder="Type a word"
        />
      </div>
      <div class="stage-tools">
        <button class="btn btn-sm" aria-pressed={points() && !solid()} disabled={solid()} onClick={() => setPoints(!points())} title="Show the skeleton points">
          <Icon name="points" /> Points
        </button>
        <button class="btn btn-sm" aria-pressed={solid()} onClick={() => setSolid(!solid())} title="Fill the letters">
          Solid
        </button>
      </div>
      </div>
      <svg role="img" aria-label={`Construction drawing of “${text()}”`}>
        {/* metric lines */}
        <For each={METRIC_LINES}>
          {(ml) => (
            <g>
              <line class="m-hit" x1={0} x2={size().w} y1={Y(metrics()[ml.key])} y2={Y(metrics()[ml.key])}
                onPointerDown={(e) => startDrag(e, { kind: "metric", key: ml.key, startVal: metrics()[ml.key] })} />
              <line class="m-line" classList={{ active: drag()?.key === ml.key }} x1={0} x2={size().w} y1={Y(metrics()[ml.key])} y2={Y(metrics()[ml.key])} />
              <text class="m-label" x={14} y={labelYs()[ml.key]}>
                {ml.label} {String(metrics()[ml.key]).replace("-", "−")}
              </text>
            </g>
          )}
        </For>
        <line class="m-line base" x1={0} x2={size().w} y1={Y(0)} y2={Y(0)} />
        <text class="m-label" x={14} y={labelYs().baseline}>baseline 0</text>

        {/* advance lines */}
        <Index each={layout().items}>
          {(it) => (
            <>
              <line class="adv-line" x1={X(it().x)} x2={X(it().x)} y1={58} y2={size().h - 10} />
              <Show when={it().advance * view().s > 30}><text class="adv-label" x={X(it().x) + 4} y={70}>{it().advance}</text></Show>
            </>
          )}
        </Index>
        <line class="adv-line" x1={X(layout().width)} x2={X(layout().width)} y1={58} y2={size().h - 10} />

        {/* ink */}
        <Index each={layout().items}>
          {(it, i) => (
            <Show
              when={it().glyph}
              fallback={
                <Show when={it().char !== " "}>
                  <rect class="ink missing" x={X(it().x + 40)} y={Y(metrics().capHeight)} width={(MISSING_ADVANCE - 80) * view().s} height={metrics().capHeight * view().s} rx={4} />
                  <rect class="ink missing-hit" x={X(it().x)} y={Y(metrics().ascender)} width={MISSING_ADVANCE * view().s} height={(metrics().ascender - metrics().descender) * view().s}
                    onDblClick={() => openGlyph(it().char)}>
                    <title>Missing “{it().char}”. Double-click to draw it.</title>
                  </rect>
                </Show>
              }
            >
              {(g) => (
                <g
                  transform={`translate(${X(it().x + g().dx)} ${view().oy}) scale(${view().s})`}
                  onDblClick={() => openGlyph(it().char)}
                  class="letter"
                  onPointerEnter={() => setHoverIdx(i)}
                  onPointerLeave={() => !xf() && !mv() && setHoverIdx(null)}
                  onPointerDown={(e) => startMove(e, i)}
                >
                  <path class="ink" classList={{ outline: !solid() }} d={contoursToD(g().contours)} fill-rule="nonzero" style={{ opacity: hoverIdx() === i && !solid() ? 1 : undefined }} />
                  <Show when={points() && !solid()}>
                    <path class="skel" d={stageSkeletonD(g().skeleton)} />
                  </Show>
                </g>
              )}
            </Show>
          )}
        </Index>

        {/* points */}
        <Show when={points() && !solid() && view().s >= 0.07}>
          <For each={pointIndices()}>
            {(i) => {
              const it = () => layout().items[i];
              const paths = createMemo(() => it()?.glyph?.skeleton);
              const ox = () => it().x + it().glyph!.dx;
              return (
                <Index each={paths()}>
                  {(path, pi) => (
                    <Show when={path().kind === "stroke" && !path().id.startsWith("mark")}>
                      <Index each={path().nodes}>
                        {(node, ni) => (
                          <g>
                            <Show when={node().hi}>
                              <line class="handle-line" x1={X(ox() + node().x)} y1={Y(node().y)} x2={X(ox() + node().x + node().hi![0])} y2={Y(node().y + node().hi![1])} />
                              <circle class="hnode" cx={X(ox() + node().x + node().hi![0])} cy={Y(node().y + node().hi![1])} r={3.5}
                                onPointerDown={(e) => nodeDown(e, it().char, pi, ni, "hi")} />
                            </Show>
                            <Show when={node().ho}>
                              <line class="handle-line" x1={X(ox() + node().x)} y1={Y(node().y)} x2={X(ox() + node().x + node().ho![0])} y2={Y(node().y + node().ho![1])} />
                              <circle class="hnode" cx={X(ox() + node().x + node().ho![0])} cy={Y(node().y + node().ho![1])} r={3.5}
                                onPointerDown={(e) => nodeDown(e, it().char, pi, ni, "ho")} />
                            </Show>
                            <rect class="node" x={X(ox() + node().x) - 4} y={Y(node().y) - 4} width={8} height={8}
                              onPointerDown={(e) => nodeDown(e, it().char, pi, ni, "node")}>
                              <title>{it().char}: {Math.round(node().x)}, {Math.round(node().y)}</title>
                            </rect>
                          </g>
                        )}
                      </Index>
                    </Show>
                  )}
                </Index>
              );
            }}
          </For>
        </Show>
        <Show when={hoverIdx() != null && hoverIdx() !== boxIdx() && layout().items[hoverIdx()!]?.glyph?.bounds}>
          {(() => {
            const it = () => layout().items[hoverIdx()!];
            const b = () => it().glyph!.bounds!;
            const ox = () => it().x + it().glyph!.dx;
            return <rect class="xf-hover" x={X(ox() + b().minX)} y={Y(b().maxY)} width={(b().maxX - b().minX) * view().s} height={(b().maxY - b().minY) * view().s} />;
          })()}
        </Show>
        <Show when={boxIdx() != null && layout().items[boxIdx()!]?.glyph?.bounds}>
          {(() => {
            const r = () => {
              const it = layout().items[boxIdx()!];
              const b = it.glyph!.bounds!;
              const ox = it.x + it.glyph!.dx;
              return { x0: X(ox + b.minX), x1: X(ox + b.maxX), y0: Y(b.maxY), y1: Y(b.minY), w: b.maxX - b.minX, h: b.maxY - b.minY };
            };
            const pos = (h: Handle): [number, number] => {
              const { x0, x1, y0, y1 } = r();
              return [h.includes("w") ? x0 : h.includes("e") ? x1 : (x0 + x1) / 2, h.includes("n") ? y0 : h.includes("s") ? y1 : (y0 + y1) / 2];
            };
            const cursor = (h: Handle) => (h === "n" || h === "s" ? "ns-resize" : h === "e" || h === "w" ? "ew-resize" : h === "nw" || h === "se" ? "nwse-resize" : "nesw-resize");
            return (
              <g>
                <rect class="xf-box" x={r().x0} y={r().y0} width={Math.max(1, r().x1 - r().x0)} height={Math.max(1, r().y1 - r().y0)} />
                <text class="xf-size" x={r().x0} y={r().y1 + 16}>
                  {(() => {
                    const gl = props.doc.glyphs[layout().items[boxIdx()!].char];
                    const sp = props.doc.params.spacing;
                    return mv()?.moved && gl ? `← ${sp + gl.lsb}   ${sp + gl.rsb} →` : `${Math.round(r().w)} × ${Math.round(r().h)}`;
                  })()}
                </text>
                <Show when={guides().some((g) => g.axis === "x")}>
                  <line class="snap-guide" x1={r().x0} x2={r().x0} y1={58} y2={size().h - 10} />
                  <line class="snap-guide" x1={r().x1} x2={r().x1} y1={58} y2={size().h - 10} />
                  <text class="snap-label" x={(r().x0 + r().x1) / 2} y={r().y0 - 10} text-anchor="middle">even spacing</text>
                </Show>
                <For each={HANDLES}>
                  {(h) => (
                    <>
                      <rect class="xf-handle" x={pos(h)[0] - 4.5} y={pos(h)[1] - 4.5} width={9} height={9} />
                      <rect class="xf-hit" x={pos(h)[0] - 9} y={pos(h)[1] - 9} width={18} height={18} style={{ cursor: cursor(h) }}
                        onPointerDown={(e) => startXform(e, boxIdx()!, h)} />
                    </>
                  )}
                </For>
              </g>
            );
          })()}
        </Show>
        <For each={guides()}>
          {(g) => (
            <Show when={g.axis === "y"}>
              <line class="snap-guide" x1={0} x2={size().w} y1={Y(g.at)} y2={Y(g.at)} />
              <text class="snap-label" x={size().w - 12} y={Y(g.at) - 6} text-anchor="end">{g.label}</text>
            </Show>
          )}
        </For>
      </svg>
      <div class="stage-hint">
        <span>
          {selIdx() != null
            ? "Drag the letter to move it · sideways changes its spacing · corners resize · arrow keys nudge · Esc lets go"
            : "Drag a letter to move it · drag points to reshape · drag the blue lines to change metrics · double-click to edit"}
        </span>
      </div>
    </div>
  );
}
