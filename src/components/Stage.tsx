import { For, Show, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import { capture } from "../lib/pointer";
import type { FontDoc, GlyphPath, Metrics } from "../types/font";
import { METRIC_SPECS } from "../constants/defaults";
import { contoursToD, layoutText, materialize, skeletonToD, MISSING_ADVANCE } from "../lib/compile";
import { inverseDelta } from "../lib/geometry";
import { commit, editPaths, setMetric, setSample } from "../lib/store";
import { setSelectedChar } from "../lib/ui-state";
import { navigate } from "../lib/router";
import { Icon } from "./ui/Icon";
import { HANDLES, boxMap, dragBox, mapPaths, metricCands, type Guide, type Handle, type SnapSet } from "../lib/transform";
import type { Bounds } from "../types/font";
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

export function Stage(props: { doc: FontDoc; fontId: string }) {
  let host!: HTMLDivElement;
  const [size, setSize] = createSignal({ w: 800, h: 400 });
  const [points, setPoints] = createSignal(true);
  const [solid, setSolid] = createSignal(false);
  const [drag, setDrag] = createSignal<Drag | null>(null);
  const [hoverIdx, setHoverIdx] = createSignal<number | null>(null);
  const [metaDown, setMetaDown] = createSignal(false);
  const [resizeMode, setResizeMode] = createSignal(false);
  const [activeIdx, setActiveIdx] = createSignal<number | null>(null);
  const [xf, setXf] = createSignal<Xform | null>(null);
  const [guides, setGuides] = createSignal<Guide[]>([]);
  /** the letter whose resize box is showing */
  const boxIdx = () => xf()?.idx ?? (metaDown() ? hoverIdx() : resizeMode() ? activeIdx() : null);
  const resizing = () => metaDown() || resizeMode();
  createEffect(on(guides, (gs, prev) => {
    const key = (l?: Guide[]) => (l ?? []).map((g) => g.axis + g.at).join("|");
    if (gs.length && key(gs) !== key(prev)) play("snap");
  }, { defer: true }));

  onMount(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(host);
    const kd = (e: KeyboardEvent) => (e.key === "Meta" || e.key === "Control") && setMetaDown(true);
    const ku = (e: KeyboardEvent) => (e.key === "Meta" || e.key === "Control") && setMetaDown(false);
    const blur = () => setMetaDown(false);
    window.addEventListener("keydown", kd);
    window.addEventListener("keyup", ku);
    window.addEventListener("blur", blur);
    onCleanup(() => {
      ro.disconnect();
      window.removeEventListener("keydown", kd);
      window.removeEventListener("keyup", ku);
      window.removeEventListener("blur", blur);
    });
  });

  const text = () => props.doc.sample || "Handgloves";
  const layout = createMemo(() => layoutText(props.doc, text()));
  const view = createMemo(() => {
    const { w, h } = size();
    const m = props.doc.metrics;
    const top = Math.max(m.ascender, m.capHeight) + 140;
    const bottom = m.descender - 60;
    const padL = 120, padR = 40, padT = 84, padB = 34;
    const width = Math.max(layout().width, 200);
    const s = Math.max(0.02, Math.min((w - padL - padR) / width, (h - padT - padB) / (top - bottom)));
    const ox = padL + (w - padL - padR - width * s) / 2;
    const oy = padT + top * s + (h - padT - padB - (top - bottom) * s) / 2;
    return { s, ox, oy, width };
  });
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

  const onMove = (e: PointerEvent) => {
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
  const onUp = () => {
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
    const m = props.doc.metrics;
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

  return (
    <div
      ref={host}
      class="stage"
      classList={{ dragging: !!drag() || !!xf(), "xf-ready": resizing() && hoverIdx() != null }}
      onPointerMove={onMove}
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
        <button class="btn btn-sm" aria-pressed={points() && !solid() && !resizing()} disabled={solid() || resizing()} onClick={() => setPoints(!points())} title="Show the skeleton points">
          <Icon name="points" /> Points
        </button>
        <button class="btn btn-sm" aria-pressed={resizeMode()} onClick={() => { setResizeMode(!resizeMode()); setActiveIdx(null); }} title="Resize letters (or hold ⌘ and drag)">
          <Icon name="fit" /> Resize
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
              <line class="m-hit" x1={0} x2={size().w} y1={Y(props.doc.metrics[ml.key])} y2={Y(props.doc.metrics[ml.key])}
                onPointerDown={(e) => startDrag(e, { kind: "metric", key: ml.key, startVal: props.doc.metrics[ml.key] })} />
              <line class="m-line" classList={{ active: drag()?.key === ml.key }} x1={0} x2={size().w} y1={Y(props.doc.metrics[ml.key])} y2={Y(props.doc.metrics[ml.key])} />
              <text class="m-label" x={14} y={labelYs()[ml.key]}>
                {ml.label} {String(props.doc.metrics[ml.key]).replace("-", "−")}
              </text>
            </g>
          )}
        </For>
        <line class="m-line base" x1={0} x2={size().w} y1={Y(0)} y2={Y(0)} />
        <text class="m-label" x={14} y={labelYs().baseline}>baseline 0</text>

        {/* advance lines */}
        <For each={layout().items}>
          {(it) => (
            <>
              <line class="adv-line" x1={X(it.x)} x2={X(it.x)} y1={58} y2={size().h - 10} />
              <Show when={it.advance * view().s > 30}><text class="adv-label" x={X(it.x) + 4} y={70}>{it.advance}</text></Show>
            </>
          )}
        </For>
        <line class="adv-line" x1={X(layout().width)} x2={X(layout().width)} y1={58} y2={size().h - 10} />

        {/* ink */}
        <For each={layout().items}>
          {(it, i) => (
            <Show
              when={it.glyph}
              fallback={
                <Show when={it.char !== " "}>
                  <rect class="ink missing" x={X(it.x + 40)} y={Y(props.doc.metrics.capHeight)} width={(MISSING_ADVANCE - 80) * view().s} height={props.doc.metrics.capHeight * view().s} rx={4} />
                  <rect class="ink missing-hit" x={X(it.x)} y={Y(props.doc.metrics.ascender)} width={MISSING_ADVANCE * view().s} height={(props.doc.metrics.ascender - props.doc.metrics.descender) * view().s}
                    onDblClick={() => openGlyph(it.char)}>
                    <title>Missing “{it.char}”. Double-click to draw it.</title>
                  </rect>
                </Show>
              }
            >
              {(g) => (
                <g
                  transform={`translate(${X(it.x + g().dx)} ${view().oy}) scale(${view().s})`}
                  onDblClick={() => openGlyph(it.char)}
                  onPointerEnter={() => setHoverIdx(i())}
                  onPointerLeave={() => !xf() && setHoverIdx(null)}
                  onPointerDown={(e) => {
                    if (!(e.metaKey || e.ctrlKey || resizeMode())) return;
                    setActiveIdx(i());
                    startXform(e, i(), "move");
                  }}
                >
                  <path class="ink" classList={{ outline: !solid() }} d={contoursToD(g().contours)} fill-rule="nonzero" style={{ opacity: hoverIdx() === i() && !solid() ? 1 : undefined }} />
                  <Show when={points() && !solid()}>
                    <path class="skel" d={skeletonToD(g().skeleton.filter((p) => p.kind === "stroke"))} />
                  </Show>
                </g>
              )}
            </Show>
          )}
        </For>

        {/* points */}
        <Show when={points() && !solid() && !resizing() && view().s >= 0.07}>
          <For each={layout().items.filter((it) => it.glyph && it.char !== " " && layout().items.findIndex((o) => o.char === it.char) === layout().items.indexOf(it))}>
            {(it) => {
              const g = () => it.glyph!;
              const ox = () => it.x + g().dx;
              return (
                <For each={g().skeleton}>
                  {(path, pi) => (
                    <Show when={path.kind === "stroke" && !path.id.startsWith("mark")}>
                      <For each={path.nodes}>
                        {(node, ni) => (
                          <g>
                            <Show when={node.hi}>
                              <line class="handle-line" x1={X(ox() + node.x)} y1={Y(node.y)} x2={X(ox() + node.x + node.hi![0])} y2={Y(node.y + node.hi![1])} />
                              <circle class="hnode" cx={X(ox() + node.x + node.hi![0])} cy={Y(node.y + node.hi![1])} r={3.5}
                                onPointerDown={(e) => nodeDown(e, it.char, pi(), ni(), "hi")} />
                            </Show>
                            <Show when={node.ho}>
                              <line class="handle-line" x1={X(ox() + node.x)} y1={Y(node.y)} x2={X(ox() + node.x + node.ho![0])} y2={Y(node.y + node.ho![1])} />
                              <circle class="hnode" cx={X(ox() + node.x + node.ho![0])} cy={Y(node.y + node.ho![1])} r={3.5}
                                onPointerDown={(e) => nodeDown(e, it.char, pi(), ni(), "ho")} />
                            </Show>
                            <rect class="node" x={X(ox() + node.x) - 4} y={Y(node.y) - 4} width={8} height={8}
                              onPointerDown={(e) => nodeDown(e, it.char, pi(), ni(), "node")}>
                              <title>{it.char}: {Math.round(node.x)}, {Math.round(node.y)}</title>
                            </rect>
                          </g>
                        )}
                      </For>
                    </Show>
                  )}
                </For>
              );
            }}
          </For>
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
                <text class="xf-size" x={r().x0} y={r().y1 + 16}>{Math.round(r().w)} × {Math.round(r().h)}</text>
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
          {resizing()
            ? "Drag a corner to resize, an edge to stretch, inside to move · shift frees the corners · ⌥ resizes from the centre"
            : "Drag points to reshape a letter · drag the blue lines to change metrics · ⌘-drag a letter to resize it · double-click to edit"}
        </span>
      </div>
    </div>
  );
}
