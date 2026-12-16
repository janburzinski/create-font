import { batch, For, Index, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount } from "solid-js";
import { capture, createSnapGuides, dragDelta, keyTakenElsewhere, lockDragAxis } from "../../lib/app/pointer";
import { frameUpdate } from "../../lib/app/frame";
import type { FontDoc, Glyph, GlyphPath, Metrics, Vec } from "../../types/font";
import type { StageEdit } from "../../types/editor";
import { METRIC_SPECS } from "../../constants/defaults";
import { bearings, contoursToD, editablePaths, layoutText, skeletonToD } from "../../lib/glyphs/compile";
import { pairKern } from "../../lib/glyphs/kerning";
import { inverseDelta } from "../../lib/glyphs/geometry";
import { commit, editPaths, mutate, setMetric, setSample } from "../../lib/data/store";
import { setSelectedChar } from "../../lib/app/ui-state";
import { navigate } from "../../lib/app/router";
import { Icon } from "../ui/Icon";
import { boxMap, dragBox, editNodeAt, handleCursor, handlePosition, mapPaths, metricCands, moveHandle } from "../../lib/glyphs/transform";
import type { Handle, Guide, LineGuide } from "../../types/glyphs";
import { MISSING_ADVANCE } from "../../constants/glyphs";
import { HANDLES } from "../../constants/editor";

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
  const [gesture, setGesture] = createSignal<{ id: number; origin: Vec; edit: StageEdit; view: { s: number; ox: number; oy: number } } | null>(null);
  const [hoverIdx, setHoverIdx] = createSignal<number | null>(null);
  const [selIdx, setSelIdx] = createSignal<number | null>(null);
  const [guides, setGuides] = createSnapGuides();
  const letterEdit = () => {
    const edit = gesture()?.edit;
    return edit?.kind === "box" || edit?.kind === "move" ? edit : undefined;
  };
  const boxIdx = () => letterEdit()?.idx ?? selIdx();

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
  const layout = createMemo(() => layoutText(props.doc, text(), pairKern));
  const metrics = createMemo(() => props.doc.metrics);
  const view = createMemo(() => {
    // Keep pointer deltas in the same coordinate system until release.
    const active = gesture();
    if (active) return active.view;
    const { w, h } = size();
    const m = metrics();
    const sample = layout();
    let top = Math.max(m.ascender, m.capHeight, m.xHeight) + 140;
    let bottom = m.descender - 60;
    let left = 0, right = Math.max(sample.width, 200);
    // Custom outlines can extend beyond both the metrics and the advance box.
    for (const { glyph, x } of sample.items) {
      if (!glyph?.bounds) continue;
      const b = glyph.bounds;
      top = Math.max(top, b.maxY);
      bottom = Math.min(bottom, b.minY);
      left = Math.min(left, x + glyph.dx + b.minX);
      right = Math.max(right, x + glyph.dx + b.maxX);
    }
    const padL = 120, padR = 40, padT = 84, padB = 34;
    const wUnits = right - left;
    const s = Math.min(Math.max(1, w - padL - padR) / wUnits, Math.max(1, h - padT - padB) / (top - bottom));
    const ox = padL + (w - padL - padR - wUnits * s) / 2 - left * s;
    const oy = padT + top * s + (h - padT - padB - (top - bottom) * s) / 2;
    return { s, ox, oy };
  });
  createEffect(on(text, () => setSelIdx(null), { defer: true }));
  const Y = (y: number) => view().oy - y * view().s;
  const X = (x: number) => view().ox + x * view().s;

  const begin = (e: PointerEvent, edit: StageEdit) => {
    e.preventDefault();
    e.stopPropagation();
    // keys go to the drawing now, not to the last button or slider used
    host.focus({ preventScroll: true });
    moves.flush();
    capture(host, e.pointerId);
    setGesture({ id: e.pointerId, origin: [e.clientX, e.clientY], edit, view: view() });
  };

  const startXform = (e: PointerEvent, idx: number, handle: Handle) => {
    const item = layout().items[idx];
    const g = item?.glyph;
    if (!g?.bounds) return;
    begin(e, {
      kind: "box", char: item.char, idx, handle, box: g.bounds,
      base: editablePaths(props.doc, item.char),
      inset: g.skeleton.some((p) => p.kind === "stroke") ? props.doc.params.weight / 2 : 0,
      snap: { xs: [], ys: metricCands(props.doc), threshold: 8 / view().s },
    });
  };

  const startMove = (e: PointerEvent, idx: number) => {
    const item = layout().items[idx];
    const box = item?.glyph?.bounds;
    const glyph = item && props.doc.glyphs[item.char];
    if (!box || !glyph) return;
    setSelIdx(idx);
    begin(e, { kind: "move", char: item.char, idx, glyph, box, base: editablePaths(props.doc, item.char), moved: false });
  };

  /** New spacing and vertical offset for a letter; only a vertical move touches its outline. */
  const placeLetter = (char: string, lsb: number, rsb: number, dy: number, transient: boolean, from?: { glyph: Glyph; base: GlyphPath[] }) => {
    mutate((d) => {
      const g0 = from?.glyph ?? d.glyphs[char];
      if (!g0) return d;
      let next: Glyph = { ...g0, lsb, rsb };
      if (dy) {
        const base = from?.base ?? editablePaths(d, char);
        const paths = mapPaths(base, () => true, ([x, y]) => [x, y + dy], d.params);
        next = { ...next, mode: "custom", source: g0.mode === "custom" ? g0.source : "edit", paths };
      }
      return { ...d, glyphs: { ...d.glyphs, [char]: next } };
    }, { transient });
  };

  const onKey = (e: KeyboardEvent) => {
    if (keyTakenElsewhere(e)) return;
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

  const moveLetter = (edit: Extract<StageEdit, { kind: "move" }>, [dx, dy]: Vec, shift: boolean) => {
    if (shift) [dx, dy] = lockDragAxis([dx, dy]);
    const scale = view().s;
    const guides: Guide[] = [];
    // Sideways motion changes the bearings by equal and opposite amounts.
    let spacing = Math.abs(dx) < 4 ? 0 : dx / scale;
    const { lsb, rsb } = edit.glyph;
    const even = (rsb - lsb) / 2;
    if (spacing && Math.abs(spacing - even) * scale < 7) {
      spacing = even;
      guides.push({ axis: "x", at: 0, label: "even spacing" });
    }
    const offset = Math.round(spacing);
    let height = 0;
    if (Math.abs(dy) >= 8) {
      const snapped = dragBox(edit.box, "move", 0, dy / scale, { shift: false, fromCenter: false }, { xs: [], ys: metricCands(props.doc), threshold: 8 / scale });
      height = Math.round(snapped.box.minY - edit.box.minY);
      guides.push(...snapped.guides);
    }
    setGuides(guides);
    placeLetter(edit.char, lsb + offset, rsb - offset, height, true, edit);
  };

  const moves = frameUpdate((e: PointerEvent) => batch(() => {
    const active = gesture();
    if (active?.id !== e.pointerId) return;
    const { origin, edit } = active;
    const point: Vec = [e.clientX, e.clientY];
    const scale = view().s;
    if (edit.kind === "move") {
      const pixels = dragDelta(origin, point, 1);
      if (!edit.moved) {
        if (Math.hypot(...pixels) < 3) return;
        setGesture({ ...active, edit: { ...edit, moved: true } });
      }
      moveLetter(edit, pixels, e.shiftKey);
      return;
    }
    const [dx, dy] = dragDelta(origin, point, scale);
    if (edit.kind === "metric") {
      const { key, min, max } = edit.spec;
      setMetric(key, Math.round(Math.max(min, Math.min(max, edit.value + dy))), { transient: true });
      return;
    }
    const params = props.doc.params;
    let paths: GlyphPath[];
    if (edit.kind === "box") {
      const { box, guides } = dragBox(edit.box, edit.handle, dx, dy, { shift: e.shiftKey, fromCenter: e.altKey }, edit.snap);
      setGuides(guides);
      paths = mapPaths(edit.base, () => true, boxMap(edit.box, box, edit.inset), params);
    } else {
      const delta = inverseDelta(params, dx, dy);
      const part = edit.part;
      paths = editNodeAt(edit.base, edit.ref, (node) => part === "node"
        ? { ...node, x: Math.round(node.x + delta[0]), y: Math.round(node.y + delta[1]) }
        : moveHandle(node, part, delta, "integer", true));
    }
    editPaths(edit.char, () => paths, "edit", { transient: true });
  }));

  const onUp = (e: PointerEvent) => {
    if (gesture()?.id !== e.pointerId) return;
    moves.flush();
    setGesture(null);
    setGuides([]);
    commit();
  };

  const nodeDown = (e: PointerEvent, char: string, p: number, n: number, part: "node" | "hi" | "ho") =>
    begin(e, { kind: "point", char, ref: { p, n }, part, base: editablePaths(props.doc, char) });
  const metricDown = (e: PointerEvent, key: keyof Metrics) => {
    const spec = METRIC_SPECS.find((m) => m.key === key);
    if (spec) begin(e, { kind: "metric", spec, value: metrics()[key] });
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
      const y = Math.max(l.y, prev + 16);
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

  const dragStarted = () => {
    const edit = gesture()?.edit;
    return !!edit && (edit.kind !== "move" || edit.moved);
  };
  const activeMetric = () => {
    const edit = gesture()?.edit;
    return edit?.kind === "metric" ? edit.spec.key : undefined;
  };

  return (
    <div
      ref={host}
      class="stage"
      tabIndex={-1}
      classList={{ dragging: dragStarted() }}
      onPointerDown={(e) => {
        // a press on empty canvas lets go of the selection
        if (e.target === e.currentTarget || (e.target as Element).tagName === "svg") setSelIdx(null);
      }}
      onPointerMove={(e) => {
        if (gesture()?.id === e.pointerId) moves.schedule(e);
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
                onPointerDown={(e) => metricDown(e, ml.key)} />
              <line class="m-line" classList={{ active: activeMetric() === ml.key }} x1={0} x2={size().w} y1={Y(metrics()[ml.key])} y2={Y(metrics()[ml.key])} />
            </g>
          )}
        </For>
        <line class="m-line base" x1={0} x2={size().w} y1={Y(0)} y2={Y(0)} />
        {/* Paint the labels above every guide, including closely spaced neighbours. */}
        <For each={METRIC_LINES}>
          {(ml) => (
            <text class="m-label" x={14} y={labelYs()[ml.key]}>
              {ml.label} {String(metrics()[ml.key]).replace("-", "−")}
            </text>
          )}
        </For>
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
                  onPointerLeave={() => !letterEdit() && setHoverIdx(null)}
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
            return (
              <g>
                <rect class="xf-box" x={r().x0} y={r().y0} width={Math.max(1, r().x1 - r().x0)} height={Math.max(1, r().y1 - r().y0)} />
                <text class="xf-size" x={r().x0} y={r().y1 + 16}>
                  {(() => {
                    const char = layout().items[boxIdx()!].char;
                    const gl = props.doc.glyphs[char];
                    const sp = props.doc.params.spacing;
                    const edit = letterEdit();
                    const b = gl ? bearings(props.doc, char) : null;
                    return edit?.kind === "move" && edit.moved && b ? `← ${sp + b.lsb}   ${sp + b.rsb} →` : `${Math.round(r().w)} × ${Math.round(r().h)}`;
                  })()}
                </text>
                <Show when={guides().some((g) => g.axis === "x")}>
                  <line class="snap-guide" x1={r().x0} x2={r().x0} y1={58} y2={size().h - 10} />
                  <line class="snap-guide" x1={r().x1} x2={r().x1} y1={58} y2={size().h - 10} />
                  <text class="snap-label" x={(r().x0 + r().x1) / 2} y={r().y0 - 10} text-anchor="middle">even spacing</text>
                </Show>
                <For each={HANDLES}>
                  {(h) => {
                    const pos = createMemo(() => handlePosition(h, r()));
                    return (
                      <>
                        <rect class="xf-handle" x={pos()[0] - 4.5} y={pos()[1] - 4.5} width={9} height={9} />
                        <rect class="xf-hit" x={pos()[0] - 9} y={pos()[1] - 9} width={18} height={18} style={{ cursor: handleCursor(h) }}
                          onPointerDown={(e) => startXform(e, boxIdx()!, h)} />
                      </>
                    );
                  }}
                </For>
              </g>
            );
          })()}
        </Show>
        <For each={guides().filter((g): g is LineGuide => g.axis === "y")}>
          {(g) => (
            <>
              <line class="snap-guide" x1={0} x2={size().w} y1={Y(g.at)} y2={Y(g.at)} />
              <text class="snap-label" x={size().w - 12} y={Y(g.at) - 6} text-anchor="end">{g.label}</text>
            </>
          )}
        </For>
      </svg>
    </div>
  );
}
