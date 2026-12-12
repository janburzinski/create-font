import { batch, For, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount } from "solid-js";
import { capture, createSnapGuides, dragDelta, keyTakenElsewhere } from "../../lib/app/pointer";
import { frameUpdate } from "../../lib/app/frame";
import type { Bounds, GlyphPath, NodeRef, PathNode, Vec } from "../../types/font";
import type { CanvasView, GlyphAction, GlyphEditorProps, GlyphGesture } from "../../types/editor";
import { bearings, compileGlyph, contoursToD, editablePaths, skeletonToD } from "../../lib/glyphs/compile";
import { distToPolyline, flattenPath, inverseDelta, inverseNode, inversePoint, pointInPolygons, roundTenth } from "../../lib/glyphs/geometry";
import { strokeFromInk } from "../../lib/glyphs/fit";
import { commit, editPaths } from "../../lib/data/store";
import { penOnly, setPenOnly } from "../../lib/app/ui-state";
import { uid } from "../../lib/glyphs/id";
import { play } from "../../lib/sound/sound";
import { createRoundingHandles } from "./RoundingHandles";
import { boxMap, dragBox, editNodeAt, handleCursor, handlePosition, mapPaths, metricCands, moveHandle, partCands, pathFragment, pathsInkBounds, snapPointDelta, lockAngle, snapAlongRay } from "../../lib/glyphs/transform";
import type { Handle, Cand, Guide, SnapSet } from "../../types/glyphs";
import { HANDLES } from "../../constants/editor";

const nodeKey = (p: number, n: number) => p + ":" + n;

export function GlyphEditor(props: GlyphEditorProps) {
  let host!: HTMLDivElement;
  const [size, setSize] = createSignal({ w: 600, h: 500 });
  const [view, setView] = createSignal({ s: 0.4, ox: 100, oy: 400 });
  const [gesture, setGesture] = createSignal<GlyphGesture | null>(null);
  const [penPath, setPenPath] = createSignal<number | null>(null);
  const [spaceDown, setSpaceDown] = createSignal(false);
  const [metaDown, setMetaDown] = createSignal(false);
  const [guides, setGuides] = createSnapGuides();
  // where the Pen would place its next point; shown without a sound, since nothing changes yet
  const [hoverGuides, setHoverGuides] = createSignal<Guide[]>([]);
  createEffect(on(() => props.tool, () => setHoverGuides([]), { defer: true }));
  const touches = new Map<number, Vec>();
  const sel = () => props.mode === "edit" ? props.selection() : [];
  const setSel = (next: NodeRef[]) => {
    if (props.mode === "edit") props.setSelection(next);
  };
  const selKeys = createMemo(() => new Set(sel().map(({ p, n }) => nodeKey(p, n))));

  const glyph = createMemo(() => compileGlyph(props.doc, props.char));
  const coarse = matchMedia("(pointer: coarse)").matches;

  const fit = () => {
    const { w, h } = size();
    const m = props.doc.metrics;
    const top = Math.max(m.ascender, m.capHeight) + 150;
    const bottom = m.descender - 90;
    const g = glyph();
    const b = g?.bounds;
    const cx = b ? (b.minX + b.maxX) / 2 : 280 * props.doc.params.width;
    const gw = b ? b.maxX - b.minX + 2 * props.doc.params.spacing + 200 : 700;
    const s = Math.max(0.05, Math.min((h - 40) / (top - bottom), (w - 60) / Math.max(gw, 760)));
    setView({ s, ox: w / 2 - cx * s, oy: 20 + top * s + (h - 40 - (top - bottom) * s) / 2 });
  };

  onMount(() => {
    const ro = new ResizeObserver(([e]) => {
      const first = size().w === 600 && size().h === 500;
      setSize({ w: e.contentRect.width, h: e.contentRect.height });
      if (first) fit();
    });
    ro.observe(host);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = host.getBoundingClientRect();
      const v = view();
      if (e.ctrlKey || e.metaKey) {
        zoomAt([e.clientX - r.left, e.clientY - r.top], v.s * Math.exp(-e.deltaY * 0.01));
      } else setView({ ...v, ox: v.ox - e.deltaX, oy: v.oy - e.deltaY });
    };
    host.addEventListener("wheel", wheel, { passive: false });
    const kd = (e: KeyboardEvent) => {
      if (e.key === "Meta" || e.key === "Control") setMetaDown(true);
      onKey(e);
    };
    const ku = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpaceDown(false);
      if (e.key === "Meta" || e.key === "Control") setMetaDown(false);
    };
    const blur = () => setMetaDown(false);
    window.addEventListener("keydown", kd);
    window.addEventListener("keyup", ku);
    window.addEventListener("blur", blur);
    onCleanup(() => window.removeEventListener("blur", blur));
    onCleanup(() => {
      ro.disconnect();
      host.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", kd);
      window.removeEventListener("keyup", ku);
    });
  });

  createEffect(on(() => props.char, () => {
    moves.cancel();
    setPenPath(null);
    setSel([]);
    queueMicrotask(fit);
  }, { defer: true }));
  createEffect(on(() => props.tool, () => setPenPath(null), { defer: true }));

  const zoom = (v: CanvasView, [fx, fy]: Vec, [tx, ty]: Vec, scale: number) => {
    const s = Math.max(0.04, Math.min(8, scale));
    const ux = (fx - v.ox) / v.s, uy = (v.oy - fy) / v.s;
    setView({ s, ox: tx - ux * s, oy: ty + uy * s });
  };
  const zoomAt = (at: Vec, scale: number) => zoom(view(), at, at, scale);
  const zoomBy = (f: number) => zoomAt([size().w / 2, size().h / 2], view().s * f);

  const X = (x: number) => view().ox + x * view().s;
  const Y = (y: number) => view().oy - y * view().s;
  const local = (e: PointerEvent, rect = host.getBoundingClientRect()): Vec =>
    [e.clientX - rect.left, e.clientY - rect.top];
  /** screen px to display (transformed) units */
  const toUnits = (p: Vec): Vec => [(p[0] - view().ox) / view().s, (view().oy - p[1]) / view().s];
  /** screen px to skeleton units */
  const toSkel = (p: Vec): Vec => {
    const [x, y] = toUnits(p);
    return inversePoint(props.doc.params, x, y);
  };

  const basePaths = () => editablePaths(props.doc, props.char);
  const transient = (paths: GlyphPath[]) => editPaths(props.char, () => paths, "edit", { transient: true });
  const pen = () => props.doc.params.weight / 2;

  // Selection geometry is shared by the idle box, its drag and its snap targets.
  const selectedParts = (paths: GlyphPath[], scope: ReadonlySet<string>) => paths.flatMap((path, p) => {
    const part = pathFragment(path, (n) => scope.has(nodeKey(p, n)));
    return part ? [part] : [];
  });
  const boxInfo = createMemo<{ box: Bounds; inset: number; scope: ReadonlySet<string> | null } | null>(() => {
    const g = glyph();
    if (!g) return null;
    const active = gesture();
    if (active?.kind === "box") {
      const { scope, inset } = active;
      const box = scope ? pathsInkBounds(selectedParts(g.skeleton, scope), pen()) : g.bounds;
      return { box: box ?? active.box, inset, scope };
    }
    if (active && active.kind !== "pan" && active.kind !== "pinch") return null;
    const whole = props.transformAll || (metaDown() && (sel().length < 2 || props.mode === "write"));
    if (whole) return g.bounds
      ? { box: g.bounds, inset: g.skeleton.some((p) => p.kind === "stroke") ? pen() : 0, scope: null }
      : null;
    if (props.tool !== "select" || props.mode !== "edit" || sel().length < 2) return null;
    const scope = selKeys();
    const parts = selectedParts(g.skeleton, scope);
    const box = pathsInkBounds(parts, pen());
    return box ? { box, inset: parts.some((p) => p.kind === "stroke") ? pen() : 0, scope } : null;
  });

  const begin = (e: PointerEvent, action: GlyphAction) =>
    setGesture({ ...action, id: e.pointerId, finger: e.pointerType === "touch" });

  const startBox = (e: PointerEvent, start: Vec, handle: Handle, requireInside = false) => {
    const info = boxInfo();
    if (!info) return false;
    const { box, inset, scope } = info;
    if (requireInside) {
      const [x, y] = toUnits(start);
      const pad = 6 / view().s;
      if (x < box.minX - pad || x > box.maxX + pad || y < box.minY - pad || y > box.maxY + pad) return false;
    }
    const parts = scope ? (glyph()?.skeleton ?? []).flatMap((path, p) => {
      const rest = pathFragment(path, (n) => !scope.has(nodeKey(p, n)));
      const bounds = rest && pathsInkBounds([rest], pen());
      return bounds ? [bounds] : [];
    }) : [];
    const { xs, ys } = partCands(parts);
    begin(e, {
      kind: "box", start, base: basePaths(), handle, box, inset, scope,
      snap: { xs, ys: [...metricCands(props.doc), ...ys], threshold: 7 / view().s, middleToLines: box.maxY - box.minY <= inset * 2 + 30 },
    });
    return true;
  };

  const translate = (paths: GlyphPath[], keys: ReadonlySet<string>, [dx, dy]: Vec): GlyphPath[] =>
    paths.map((path, p) => ({
      ...path,
      nodes: path.nodes.map((node, n) => keys.has(nodeKey(p, n))
        ? { ...node, x: roundTenth(node.x + dx), y: roundTenth(node.y + dy) }
        : node),
    }));

  /**
   * What a single point snaps to: other points (exactly), other strokes' centre lines, the metric lines, and the x or y
   * of other points. Strokes in `skip` move with the point, so it doesn't snap to them.
   */
  const pointSnap = (skip: number, self?: NodeRef): SnapSet => {
    const xs: Cand[] = [], ys: Cand[] = metricCands(props.doc);
    const points: NonNullable<SnapSet["points"]> = [], lines: NonNullable<SnapSet["lines"]> = [];
    glyph()?.skeleton.forEach((path, p) => {
      if (path.id.startsWith("mark")) return;
      path.nodes.forEach(({ x, y }, n) => {
        if (self && p === self.p && n === self.n) return;
        xs.push({ at: x });
        ys.push({ at: y });
        points.push({ at: [x, y], path: p });
      });
      if (p !== skip && path.kind === "stroke" && path.nodes.length >= 2) lines.push({ points: flattenPath(path), path: p });
    });
    return { xs, ys, points, lines, threshold: 6 / view().s, pointThreshold: 9 / view().s };
  };

  const startPoint = (e: PointerEvent, start: Vec, ref: NodeRef, next: NodeRef[]) => {
    const g = glyph();
    const node = g?.skeleton[ref.p]?.nodes[ref.n];
    const snap = pointSnap(ref.p, ref);
    const keys = new Set(next.map(({ p, n }) => nodeKey(p, n)));
    const base = basePaths();
    let moved = false;
    begin(e, { kind: "edit", framed: true, apply: (event, pt) => {
      if (!moved && Math.hypot(pt[0] - start[0], pt[1] - start[1]) < 3) return;
      moved = true;
      let delta = dragDelta(start, pt, view().s);
      // ⇧ keeps it at 0°, 45° or 90° from where it started, snapping only along that line
      if (event.shiftKey) {
        const { dir, t } = lockAngle(delta);
        const ray: Guide[] = node ? [{ axis: "ray", x: node.x, y: node.y, dx: dir[0], dy: dir[1] }] : [];
        const along = node && !event.altKey ? snapAlongRay([node.x, node.y], dir, t, snap) : { t, guides: ray };
        setGuides(along.guides);
        delta = [dir[0] * along.t, dir[1] * along.t];
      // ⌥ drops the point exactly where the pointer is
      } else if (node && !event.altKey) {
        const snapped = snapPointDelta([node.x, node.y], delta, snap);
        setGuides(snapped.guides);
        delta = snapped.delta;
      } else setGuides([]);
      transient(translate(base, keys, inverseDelta(props.doc.params, ...delta)));
    } });
  };

  const startSelect = (e: PointerEvent, pt: Vec, target: SVGElement) => {
    const k = target.dataset?.k;
    if (k === "round") {
      const action = rounding.start(e, target);
      if (action) begin(e, action);
      return;
    }
    const p = Number(target.dataset?.p), n = Number(target.dataset?.n);
    if (k === "node") {
      const already = selKeys().has(nodeKey(p, n));
      const next = e.shiftKey
        ? already ? sel().filter((s) => s.p !== p || s.n !== n) : [...sel(), { p, n }]
        : already ? sel() : [{ p, n }];
      setSel(next);
      if (next.length >= 2) startBox(e, pt, "move");
      else startPoint(e, pt, { p, n }, next);
      return;
    }
    // A hit on the centre line or on the ink selects the same whole stroke.
    const hit = k === "path" ? p : !k ? strokeAt(pt) : -1;
    if (hit >= 0) {
      const nodes = (glyph()?.skeleton[hit]?.nodes ?? []).map((_, n) => ({ p: hit, n }));
      const missing = nodes.filter(({ p, n }) => !selKeys().has(nodeKey(p, n)));
      const next = e.shiftKey ? [...sel(), ...missing] : missing.length ? nodes : sel();
      setSel(next);
      if (next.length >= 2) startBox(e, pt, "move");
      else if (next.length === 1) startPoint(e, pt, next[0], next);
      return;
    }
    if (!target.closest("[data-k]") && sel().length >= 2 && startBox(e, pt, "move", true)) return;
    if (k === "hi" || k === "ho") {
      const base = basePaths();
      const shown = glyph()?.skeleton[p]?.nodes[n]?.[k] ?? [0, 0];
      begin(e, { kind: "edit", framed: true, apply: (event, next) => {
        let moved = dragDelta(pt, next, view().s);
        // ⇧ keeps the handle level, upright or at 45°, as drawn
        if (event.shiftKey) {
          const locked = lockAngle([shown[0] + moved[0], shown[1] + moved[1]]);
          moved = [locked.delta[0] - shown[0], locked.delta[1] - shown[1]];
          const at = glyph()?.skeleton[p]?.nodes[n];
          setGuides(at ? [{ axis: "ray", x: at.x, y: at.y, dx: locked.dir[0], dy: locked.dir[1] }] : []);
        } else setGuides([]);
        const delta = inverseDelta(props.doc.params, ...moved);
        transient(editNodeAt(base, { p, n }, (node) => moveHandle(node, k, delta, "tenth", !event.altKey)));
      } });
      return;
    }
    begin(e, { kind: "marquee", start: pt, end: pt, add: e.shiftKey });
  };

  const sampleInk = (pt: Vec, e: PointerEvent) => {
    const [x, y] = toSkel(pt);
    return { x, y, p: e.pointerType === "pen" ? e.pressure : undefined, screen: pt };
  };

  const touchPair = () => {
    const [a, b] = touches.values();
    const center: Vec = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    return { center, distance: Math.hypot(a[0] - b[0], a[1] - b[1]) };
  };
  const startPan = (e: PointerEvent, pt: Vec) => {
    capture(host, e.pointerId);
    begin(e, { kind: "pan", start: pt, origin: [view().ox, view().oy] });
  };

  const onDown = (e: PointerEvent) => {
    if (e.pointerType === "pen") setPenOnly(true);
    const pt = local(e);
    if (e.pointerType === "touch") {
      const running = gesture();
      if (running && running.kind !== "pinch" && !running.finger) return; // palm during Pencil use
      touches.set(e.pointerId, pt);
      if (touches.size === 2) {
        moves.flush();
        if (running?.kind === "edit") commit();
        setGesture({ kind: "pinch", ...touchPair(), view: view() });
        return;
      }
      if (touches.size > 2) return;
      if (penOnly()) return startPan(e, pt);
    }
    if (e.button === 1 || spaceDown()) return startPan(e, pt);
    if (e.button !== 0) return;
    e.preventDefault();
    // keys go to the canvas now, not to the last button or field used
    host.focus({ preventScroll: true });
    capture(host, e.pointerId);
    const target = e.target as SVGElement;
    if (e.metaKey || e.ctrlKey) setMetaDown(true);

    if (target.dataset?.k === "xf") {
      const handle = HANDLES.find((h) => h === target.dataset.h);
      if (handle) startBox(e, pt, handle);
      return;
    }
    if (props.transformAll || e.metaKey || e.ctrlKey) {
      if (startBox(e, pt, "move", true) || props.transformAll) return;
    }
    switch (props.tool) {
      case "draw":
        begin(e, { kind: "draw", samples: [sampleInk(pt, e)] });
        break;
      case "erase":
        begin(e, { kind: "edit", framed: false, apply: (_, next) => eraseAt(next) });
        eraseAt(pt);
        break;
      case "pen":
        penDown(e, pt);
        break;
      case "select":
        startSelect(e, pt, target);
        break;
    }
  };

  const moveDraw = (draw: Extract<GlyphGesture, { kind: "draw" }>, e: PointerEvent, rect: DOMRect) => {
    const coalesced = e.getCoalescedEvents?.();
    const events = coalesced?.length ? coalesced : [e];
    const samples = [...draw.samples];
    for (const event of events) {
      const pt = local(event, rect);
      const last = samples[samples.length - 1].screen;
      if (Math.hypot(pt[0] - last[0], pt[1] - last[1]) < 1.2) continue;
      samples.push(sampleInk(pt, event));
    }
    if (samples.length !== draw.samples.length) setGesture({ ...draw, samples });
  };

  const applyMove = (m: GlyphGesture, e: PointerEvent) => {
    const rect = host.getBoundingClientRect();
    const pt = local(e, rect);
    if (e.pointerType === "touch" && touches.has(e.pointerId)) touches.set(e.pointerId, pt);
    switch (m.kind) {
      case "pinch": {
        if (touches.size < 2) return;
        const { center, distance } = touchPair();
        zoom(m.view, m.center, center, m.view.s * (distance / (m.distance || 1)));
        break;
      }
      case "pan":
        setView({ ...view(), ox: m.origin[0] + pt[0] - m.start[0], oy: m.origin[1] + pt[1] - m.start[1] });
        break;
      case "draw":
        moveDraw(m, e, rect);
        break;
      case "marquee":
        setGesture({ ...m, end: pt });
        break;
      case "edit":
        m.apply(e, pt);
        break;
      case "box": {
        const [dx, dy] = dragDelta(m.start, pt, view().s);
        const { box, guides } = dragBox(m.box, m.handle, dx, dy, { shift: e.shiftKey, fromCenter: e.altKey }, m.snap);
        setGuides(guides);
        transient(mapPaths(m.base, (p, n) => !m.scope || m.scope.has(nodeKey(p, n)), boxMap(m.box, box, m.inset), props.doc.params));
        break;
      }
    }
  };

  const moves = frameUpdate(({ active, event }: { active: GlyphGesture; event: PointerEvent }) => {
    if (gesture() === active) batch(() => applyMove(active, event));
  });
  const pointerMove = (e: PointerEvent) => {
    const m = gesture();
    if (!m || (m.kind !== "pinch" && m.id !== e.pointerId)) {
      // a finger left down after a pinch: keep it current, so the next pinch starts where it is
      if (e.pointerType === "touch" && touches.has(e.pointerId)) touches.set(e.pointerId, local(e));
      else if (!m && props.tool === "pen" && e.pointerType !== "touch") setHoverGuides(penSpot(local(e), e.altKey, e.shiftKey).guides);
      return;
    }
    if (m.kind === "box" || (m.kind === "edit" && m.framed)) moves.schedule({ active: m, event: e });
    else applyMove(m, e);
  };

  const marqueeBounds = ({ start, end }: Extract<GlyphAction, { kind: "marquee" }>): Bounds => ({
    minX: Math.min(start[0], end[0]), maxX: Math.max(start[0], end[0]),
    minY: Math.min(start[1], end[1]), maxY: Math.max(start[1], end[1]),
  });

  const finishMarquee = (m: Extract<GlyphAction, { kind: "marquee" }>) => {
    const { minX, maxX, minY, maxY } = marqueeBounds(m);
    if (maxX - minX < 3 && maxY - minY < 3) {
      if (!m.add) setSel([]);
      return;
    }
    const found: NodeRef[] = [];
    glyph()?.skeleton.forEach((path, p) => {
      if (path.id.startsWith("mark")) return;
      path.nodes.forEach((node, n) => {
        const x = X(node.x), y = Y(node.y);
        if (x >= minX && x <= maxX && y >= minY && y <= maxY) found.push({ p, n });
      });
    });
    setSel(m.add ? [...sel(), ...found] : found);
  };

  const onUp = (e: PointerEvent) => {
    const active = gesture();
    if (active?.kind !== "pinch" && active?.id === e.pointerId) moves.flush();
    touches.delete(e.pointerId);
    const m = gesture();
    if (!m) return;
    if (m.kind === "pinch") {
      if (touches.size < 2) setGesture(null);
      return;
    }
    if (m.id !== e.pointerId) return;
    setGesture(null);
    setGuides([]);
    if (m.kind === "marquee") return finishMarquee(m);
    if (m.kind !== "draw") return commit();
    if (e.type === "pointercancel") return;
    const tol = Math.max(2.5, Math.min(8, 2.2 / view().s));
    const stroke = strokeFromInk(m.samples, tol, Math.max(6, 4 / view().s));
    if (!stroke) return;
    const replace = props.mode === "write" && props.doc.glyphs[props.char]?.mode !== "custom";
    editPaths(props.char, (paths) => [...(replace ? [] : paths), stroke], "hand");
    play("stroke");
  };

  /** The stroke whose ink is under the pointer, nearest first, or -1. */
  const strokeAt = (pt: Vec): number => {
    const g = glyph();
    if (!g) return -1;
    const [x, y] = toUnits(pt);
    const tol = Math.max(props.doc.params.weight / 2, (coarse ? 16 : 10) / view().s);
    let idx = -1;
    let best = Infinity;
    g.skeleton.forEach((path, i) => {
      if (path.id.startsWith("mark")) return;
      const line = flattenPath(path);
      const d = path.kind === "fill" && pointInPolygons([x, y], [line]) ? 0 : distToPolyline([x, y], line, path.closed);
      if (d < tol && d < best) {
        best = d;
        idx = i;
      }
    });
    return idx;
  };

  const eraseAt = (pt: Vec) => {
    const idx = strokeAt(pt);
    if (idx < 0) return;
    editPaths(props.char, (paths) => paths.filter((_, i) => i !== idx), "edit", { transient: true });
    setSel([]);
  };

  /** Where the Pen puts a point for the pointer at pt, in display units, and what it snapped to. */
  const penSpot = (pt: Vec, free: boolean, shift = false): { at: Vec; guides: Guide[] } => {
    const at = toUnits(pt);
    const active = penPath();
    const nodes = active === null ? undefined : glyph()?.skeleton[active]?.nodes;
    const prev = nodes?.[nodes.length - 1];
    // ⇧ puts the next point at 0°, 45° or 90° from the last one
    if (shift && prev) {
      const { dir, t } = lockAngle([at[0] - prev.x, at[1] - prev.y]);
      const along = free ? { t, guides: [{ axis: "ray", x: prev.x, y: prev.y, dx: dir[0], dy: dir[1] } as Guide] } : snapAlongRay([prev.x, prev.y], dir, t, pointSnap(active ?? -1));
      return { at: [prev.x + dir[0] * along.t, prev.y + dir[1] * along.t], guides: along.guides };
    }
    if (free) return { at, guides: [] };
    const { delta, guides } = snapPointDelta(at, [0, 0], pointSnap(active ?? -1));
    return { at: [at[0] + delta[0], at[1] + delta[1]], guides };
  };

  const penDown = (e: PointerEvent, pt: Vec) => {
    setHoverGuides([]);
    const spot = penSpot(pt, e.altKey, e.shiftKey);
    setGuides(spot.guides);
    const active = penPath();
    const paths = basePaths();
    const path = active === null ? undefined : paths[active];
    // stored so it's drawn exactly at the spot, Wobble's jitter for its index included
    const [x, y] = inverseNode(props.doc.params, props.char, path && active !== null ? active : paths.length, path?.nodes.length ?? 0, ...spot.at);
    const node: PathNode = spot.guides.length ? { x: roundTenth(x), y: roundTenth(y) } : { x: Math.round(x), y: Math.round(y) };
    if (path && path.nodes.length >= 2) {
      const [first] = path.nodes;
      if (Math.hypot(X(first.x) - pt[0], Y(first.y) - pt[1]) < 12) {
        editPaths(props.char, (ps) => ps.map((p, i) => i === active ? { ...p, closed: true } : p));
        setPenPath(null);
        return;
      }
    }
    const p = path && active !== null ? active : paths.length;
    const n = path?.nodes.length ?? 0;
    editPaths(props.char, (ps) => path
      ? ps.map((current, i) => i === p ? { ...current, nodes: [...current.nodes, node] } : current)
      : [...ps, { id: uid(), kind: "stroke", closed: false, nodes: [node] }],
    "edit", { transient: true });
    if (!path) setPenPath(p);
    setSel([{ p, n }]);
    // what the point snapped to stays shown while its handles are dragged out
    const anchor = spot.guides.filter((g) => g.axis !== "ray");
    begin(e, { kind: "edit", framed: false, apply: (event, next) => {
      if (Math.hypot(next[0] - pt[0], next[1] - pt[1]) < 4) return;
      let out = dragDelta(pt, next, view().s);
      if (event.shiftKey) {
        const locked = lockAngle(out);
        out = locked.delta;
        setGuides([...anchor, { axis: "ray", x: spot.at[0], y: spot.at[1], dx: locked.dir[0], dy: locked.dir[1] }]);
      } else setGuides(anchor);
      const [kx, ky] = inverseDelta(props.doc.params, ...out);
      editPaths(props.char, (ps) => editNodeAt(ps, { p, n }, (node) => ({
        ...node, ho: [kx, ky], hi: [-kx, -ky], corner: false,
      })), "edit", { transient: true });
    } });
  };

  const deleteSelected = () => {
    const keys = selKeys();
    if (!keys.size) return;
    editPaths(props.char, (paths) => paths.map((path, p) => {
      const nodes = path.nodes.filter((_, n) => !keys.has(nodeKey(p, n)));
      return { ...path, nodes, closed: path.closed && nodes.length >= 3 };
    }).filter((p) => p.nodes.length > 0));
    setSel([]);
  };

  const nudge = (dx: number, dy: number) => {
    const keys = selKeys();
    if (keys.size) editPaths(props.char, (paths) => translate(paths, keys, inverseDelta(props.doc.params, dx, dy)));
  };

  const onKey = (e: KeyboardEvent) => {
    if (keyTakenElsewhere(e)) return;
    const t = e.target as HTMLElement;
    if (e.code === "Space") {
      setSpaceDown(true);
      if (t === document.body) e.preventDefault();
      return;
    }
    if (props.mode !== "edit") return;
    if (e.key === "Escape") {
      setPenPath(null);
      setSel([]);
    } else if (e.key === "Enter") setPenPath(null);
    else if ((e.key === "Delete" || e.key === "Backspace") && sel().length) {
      e.preventDefault();
      deleteSelected();
    } else if (e.key.startsWith("Arrow") && sel().length) {
      e.preventDefault();
      const d = e.shiftKey ? 10 : 1;
      nudge(e.key === "ArrowLeft" ? -d : e.key === "ArrowRight" ? d : 0, e.key === "ArrowUp" ? d : e.key === "ArrowDown" ? -d : 0);
    } else if ((e.metaKey || e.ctrlKey) && e.key === "a") {
      e.preventDefault();
      const all: NodeRef[] = [];
      glyph()?.skeleton.forEach((p, pi) => !p.id.startsWith("mark") && p.nodes.forEach((_, n) => all.push({ p: pi, n })));
      setSel(all);
    }
  };

  const toggleCorner = (p: number, n: number) => editPaths(props.char, (paths) =>
    editNodeAt(paths, { p, n }, (node, path) => {
      const isCorner = node.corner === true || (!node.hi && !node.ho);
      if (!isCorner) return { ...node, corner: true };
      const prev = path.nodes[n - 1] ?? (path.closed ? path.nodes[path.nodes.length - 1] : undefined);
      const next = path.nodes[n + 1] ?? (path.closed ? path.nodes[0] : undefined);
      const a = prev ?? node, b = next ?? node;
      const dx = b.x - a.x, dy = b.y - a.y;
      const l = Math.hypot(dx, dy) || 1;
      const ux = dx / l, uy = dy / l;
      const li = prev ? Math.hypot(node.x - prev.x, node.y - prev.y) / 3 : 0;
      const lo = next ? Math.hypot(next.x - node.x, next.y - node.y) / 3 : 0;
      return { ...node, corner: false, hi: prev ? [-ux * li, -uy * li] : undefined, ho: next ? [ux * lo, uy * lo] : undefined };
    }),
  );

  // ---- rendering ----------------------------------------------------------------

  const metricsLines = () => {
    const m = props.doc.metrics;
    return [
      { y: m.ascender, label: "ascender" },
      { y: m.capHeight, label: "cap" },
      { y: m.xHeight, label: "x-height" },
      { y: 0, label: "baseline" },
      { y: m.descender, label: "descender" },
    ];
  };

  const activePaths = createMemo(() => new Set(sel().map((s) => s.p)));
  const totalNodes = createMemo(() => glyph()?.skeleton.reduce((s, p) => s + p.nodes.length, 0) ?? 0);
  const showHandlesFor = (p: number) => totalNodes() <= 40 || activePaths().has(p);
  const nodeR = coarse ? 6 : 4.5;
  const hitR = coarse ? 16 : 9;
  // rounding dots appear on the strokes that have a selected point, like a shape's radius handles
  const rounding = createRoundingHandles({
    doc: () => props.doc,
    char: () => props.char,
    paths: createMemo(() => new Set(sel().map(({ p }) => p))),
    scale: () => view().s,
    X, Y, toSkel, nodeR, hitR,
  });
  createEffect(() => {
    if (!gesture()) rounding.end();
  });

  const liveD = () => {
    const m = gesture();
    if (m?.kind !== "draw") return "";
    const { samples } = m;
    const [x, y] = samples[0].screen;
    if (samples.length === 1) return `M${x} ${y}l0.1 0`;
    return "M" + samples.map(({ screen: [x, y] }) => x.toFixed(1) + " " + y.toFixed(1)).join("L");
  };

  const sidebearings = createMemo(() => {
    const g = glyph();
    const gl = props.doc.glyphs[props.char];
    if (!g?.bounds || !gl) return null;
    const sp = props.doc.params.spacing;
    const b = bearings(props.doc, props.char);
    return { l: g.bounds.minX - sp - b.lsb, r: g.bounds.maxX + sp + b.rsb };
  });

  const isDragging = () => {
    const m = gesture();
    return m?.kind === "pan" || m?.kind === "box" || (m?.kind === "edit" && m.framed);
  };
  const marquee = () => {
    const m = gesture();
    return m?.kind === "marquee" ? marqueeBounds(m) : undefined;
  };

  return (
    <div
      ref={host}
      class="editor"
      tabIndex={-1}
      data-tool={props.tool}
      classList={{ dragging: isDragging(), "xf-ready": !!boxInfo() && (metaDown() || !!props.transformAll) }}
      onPointerDown={onDown}
      onPointerMove={pointerMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onPointerLeave={() => setHoverGuides([])}
      onContextMenu={(e) => e.preventDefault()}
    >
      <svg>
        <Show when={props.mode === "write" && props.showGhost && props.char !== " "}>
          <text class="ghost-char" x={X(glyph()?.bounds ? (glyph()!.bounds!.minX + glyph()!.bounds!.maxX) / 2 : 280 * props.doc.params.width)} y={Y(0)} text-anchor="middle"
            font-size={String((props.doc.metrics.capHeight * view().s) / 0.7)}>
            {props.char}
          </text>
        </Show>
        <For each={metricsLines()}>
          {(l) => (
            <>
              <line class="m-line" classList={{ base: l.y === 0 }} x1={0} x2={size().w} y1={Y(l.y)} y2={Y(l.y)} />
              <text class="m-label" x={10} y={Y(l.y) - 5}>{l.label} {String(Math.round(l.y)).replace("-", "−")}</text>
            </>
          )}
        </For>
        <Show when={sidebearings()}>
          {(sb) => (
            <>
              <line class="sb-line" x1={X(sb().l)} x2={X(sb().l)} y1={0} y2={size().h} />
              <line class="sb-line" x1={X(sb().r)} x2={X(sb().r)} y1={0} y2={size().h} />
              <text class="sb-label" x={X(sb().r) + 5} y={18}>{glyph()?.advance}</text>
            </>
          )}
        </Show>
        <Show when={glyph()}>
          {(g) => (
            <g transform={`translate(${view().ox} ${view().oy}) scale(${view().s})`}>
              <path class="ink" classList={{ outline: props.mode === "edit" }} d={contoursToD(g().contours)} style={{ "fill-opacity": props.mode === "write" ? 0.92 : undefined }} />
              <Show when={props.mode === "edit"}>
                <path class="skel" d={skeletonToD(g().skeleton.filter((p) => p.kind === "stroke"))} />
                <path class="skel fillpath" d={skeletonToD(g().skeleton.filter((p) => p.kind === "fill" && !p.id.startsWith("mark")))} />
              </Show>
            </g>
          )}
        </Show>
        <Show when={props.mode === "edit" && props.tool === "select"}>
          <For each={glyph()?.skeleton ?? []}>
            {(path, pi) => (
              <Show when={!path.id.startsWith("mark")}>
                <path data-k="path" data-p={pi()} d={skeletonToD([path], (x, y) => [X(x), Y(y)])}
                  fill="none" stroke="transparent" stroke-width={coarse ? 22 : 12} style={{ "pointer-events": "stroke", cursor: "pointer" }} />
              </Show>
            )}
          </For>
        </Show>
        <Show when={props.mode === "edit"}>
          <For each={glyph()?.skeleton ?? []}>
            {(path, pi) => (
              <Show when={!path.id.startsWith("mark")}>
                <For each={path.nodes}>
                  {(node, ni) => (
                    <g>
                      <Show when={showHandlesFor(pi())}>
                        <For each={["hi", "ho"] as const}>
                          {(kind) => {
                            const handle = node[kind];
                            return <Show when={handle && (handle[0] || handle[1]) ? handle : undefined}>
                              {(offset) => {
                                const hx = () => X(node.x + offset()[0]);
                                const hy = () => Y(node.y + offset()[1]);
                                return <>
                                  <line class="handle-line" x1={X(node.x)} y1={Y(node.y)} x2={hx()} y2={hy()} />
                                  <circle class="hnode" cx={hx()} cy={hy()} r={nodeR - 1} />
                                  <circle class="node-hit" data-k={kind} data-p={pi()} data-n={ni()} cx={hx()} cy={hy()} r={hitR} />
                                </>;
                              }}
                            </Show>;
                          }}
                        </For>
                      </Show>
                      {node.corner === true || (!node.hi && !node.ho) ? (
                        <rect class="node" classList={{ sel: selKeys().has(nodeKey(pi(), ni())) }} x={X(node.x) - nodeR} y={Y(node.y) - nodeR} width={nodeR * 2} height={nodeR * 2} />
                      ) : (
                        <circle class="node smooth" classList={{ sel: selKeys().has(nodeKey(pi(), ni())) }} cx={X(node.x)} cy={Y(node.y)} r={nodeR + 0.5} />
                      )}
                      <circle class="node-hit" data-k="node" data-p={pi()} data-n={ni()} cx={X(node.x)} cy={Y(node.y)} r={hitR}
                        onDblClick={() => toggleCorner(pi(), ni())} />
                    </g>
                  )}
                </For>
              </Show>
            )}
          </For>
        </Show>
        <Show when={props.mode === "edit" && props.tool === "select"}>
          <rounding.Dots />
        </Show>
        <Show when={boxInfo()}>
          {(bi) => {
            const r = () => ({ x0: X(bi().box.minX), x1: X(bi().box.maxX), y0: Y(bi().box.maxY), y1: Y(bi().box.minY) });
            const hit = coarse ? 22 : 12;
            return (
              <g class="xf">
                <rect class="xf-box" x={r().x0} y={r().y0} width={Math.max(1, r().x1 - r().x0)} height={Math.max(1, r().y1 - r().y0)} />
                <text class="xf-size" x={r().x0} y={r().y1 + 16}>
                  {Math.round(bi().box.maxX - bi().box.minX)} × {Math.round(bi().box.maxY - bi().box.minY)}
                </text>
                <For each={HANDLES}>
                  {(h) => {
                    const pos = createMemo(() => handlePosition(h, r()));
                    return (
                      <>
                        <rect class="xf-handle" x={pos()[0] - 4.5} y={pos()[1] - 4.5} width={9} height={9} />
                        <rect class="xf-hit" data-k="xf" data-h={h} x={pos()[0] - hit / 2} y={pos()[1] - hit / 2} width={hit} height={hit} style={{ cursor: handleCursor(h) }} />
                      </>
                    );
                  }}
                </For>
              </g>
            );
          }}
        </Show>
        <For each={[...guides(), ...hoverGuides()]}>
          {(g) =>
            g.axis === "point" ? (
              <>
                <Show when={g.on === "path" && glyph()?.skeleton[g.path]}>
                  {(path) => <path class="snap-path" d={skeletonToD([path()], (x, y) => [X(x), Y(y)])} />}
                </Show>
                <circle class={g.on === "node" ? "snap-point snap-node" : "snap-point"} cx={X(g.x)} cy={Y(g.y)} r={g.on === "node" ? 8 : 6} />
              </>
            ) : g.axis === "ray" ? (
              <line class="snap-ray" x1={X(g.x - g.dx * 5000)} y1={Y(g.y - g.dy * 5000)} x2={X(g.x + g.dx * 5000)} y2={Y(g.y + g.dy * 5000)} />
            ) : g.axis === "y" ? (
              <>
                <line class="snap-guide" x1={0} x2={size().w} y1={Y(g.at)} y2={Y(g.at)} />
                <Show when={g.label}><text class="snap-label" x={size().w - 10} y={Y(g.at) - 6} text-anchor="end">{g.label}</text></Show>
              </>
            ) : (
              <>
                <line class="snap-guide" x1={X(g.at)} x2={X(g.at)} y1={0} y2={size().h} />
                <Show when={g.label}><text class="snap-label" x={X(g.at) + 6} y={16}>{g.label}</text></Show>
              </>
            )
          }
        </For>
        <Show when={marquee()}>
          {(box) => <rect class="marquee" x={box().minX} y={box().minY} width={box().maxX - box().minX} height={box().maxY - box().minY} />}
        </Show>
        <path class="live-ink" d={liveD()} stroke-width={Math.max(1.5, props.doc.params.weight * view().s)} />
      </svg>
      <div style={{ position: "absolute", right: "10px", bottom: "10px", display: "flex", gap: "6px" }} onPointerDown={(e) => e.stopPropagation()}>
        <button class="btn btn-sm btn-icon" title="Zoom out" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.25)}>−</button>
        <button class="btn btn-sm" title="Fit glyph" onClick={fit}>Fit</button>
        <button class="btn btn-sm btn-icon" title="Zoom in" aria-label="Zoom in" onClick={() => zoomBy(1.25)}>+</button>
      </div>
    </div>
  );
}
