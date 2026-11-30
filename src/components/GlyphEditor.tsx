import { batch, For, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount } from "solid-js";
import { capture } from "../lib/pointer";
import { frameUpdate } from "../lib/frame";
import type { FontDoc, GlyphPath, PathNode, Vec } from "../types/font";
import type { EditorTool } from "../types/ui";
import { compileGlyph, contoursToD, materialize, skeletonToD } from "../lib/compile";
import { distToPolyline, flattenPath, inverseDelta, inversePoint, pointInPolygons } from "../lib/geometry";
import { strokeFromInk, type InkPoint } from "../lib/fit";
import { commit, editPaths } from "../lib/store";
import { penOnly, setPenOnly } from "../lib/ui-state";
import { uid } from "../lib/id";
import { play } from "../lib/sound";
import { HANDLES, boxMap, dragBox, mapPaths, metricCands, partCands, pathsInkBounds, type Cand, type Guide, type Handle, type SnapSet } from "../lib/transform";
import type { Bounds } from "../types/font";

export interface Sel {
  p: number;
  n: number;
}

interface Props {
  doc: FontDoc;
  char: string;
  tool: EditorTool;
  mode: "edit" | "write";
  selection?: () => Sel[];
  setSelection?: (s: Sel[]) => void;
  showGhost?: boolean;
  onStroke?: () => void;
  /** show a resize box around the whole glyph without holding ⌘ (for touch) */
  transformAll?: boolean;
}

type Mode =
  | { k: "draw"; id: number; pts: InkPoint[]; screen: Vec[]; touch: boolean; t0: number }
  | { k: "drag"; id: number; sx: number; sy: number; base: GlyphPath[]; sel: Sel[]; moved: boolean; anchor?: Vec; snap?: SnapSet }
  | { k: "xform"; id: number; sx: number; sy: number; base: GlyphPath[]; handle: Handle; box0: Bounds; inset: number; scope: Set<string> | null; snap: SnapSet }
  | { k: "handle"; id: number; sx: number; sy: number; base: GlyphPath[]; p: number; n: number; h: "hi" | "ho" }
  | { k: "marquee"; id: number; x0: number; y0: number; x1: number; y1: number; add: boolean }
  | { k: "pan"; id: number; sx: number; sy: number; ox: number; oy: number }
  | { k: "pinch"; d0: number; cx0: number; cy0: number; s0: number; ox0: number; oy0: number }
  | { k: "erase"; id: number }
  | { k: "pen"; id: number; sx: number; sy: number; p: number; n: number };

export function GlyphEditor(props: Props) {
  let host!: HTMLDivElement;
  const [size, setSize] = createSignal({ w: 600, h: 500 });
  const [view, setView] = createSignal({ s: 0.4, ox: 100, oy: 400 });
  const [mode, setMode] = createSignal<Mode | null>(null);
  const [penPath, setPenPath] = createSignal<number | null>(null);
  const [spaceDown, setSpaceDown] = createSignal(false);
  const [metaDown, setMetaDown] = createSignal(false);
  const [guides, setGuides] = createSignal<Guide[]>([]);
  const touches = new Map<number, Vec>();
  const sel = () => props.selection?.() ?? [];
  const setSel = (s: Sel[]) => props.setSelection?.(s);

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
        const f = Math.exp(-e.deltaY * 0.01);
        zoomAt(e.clientX - r.left, e.clientY - r.top, v.s * f);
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
  // a click whenever a new guide catches
  createEffect(on(guides, (gs, prev) => {
    const key = (l?: Guide[]) => (l ?? []).map((g) => g.axis + g.at).join("|");
    if (gs.length && key(gs) !== key(prev)) play("snap");
  }, { defer: true }));

  const zoomAt = (px: number, py: number, s: number) => {
    const v = view();
    const ns = Math.max(0.04, Math.min(8, s));
    const ux = (px - v.ox) / v.s, uy = (v.oy - py) / v.s;
    setView({ s: ns, ox: px - ux * ns, oy: py + uy * ns });
  };
  const zoomBy = (f: number) => zoomAt(size().w / 2, size().h / 2, view().s * f);

  const X = (x: number) => view().ox + x * view().s;
  const Y = (y: number) => view().oy - y * view().s;
  const local = (e: PointerEvent): Vec => {
    const r = host.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  /** screen px to display (transformed) units */
  const toUnits = (p: Vec): Vec => [(p[0] - view().ox) / view().s, (view().oy - p[1]) / view().s];
  /** screen px to skeleton units */
  const toSkel = (p: Vec): Vec => {
    const [x, y] = toUnits(p);
    return inversePoint(props.doc.params, x, y);
  };

  const basePaths = (): GlyphPath[] => {
    const g = props.doc.glyphs[props.char];
    return g?.mode === "custom" ? g.paths : materialize(props.doc, props.char);
  };

  const isTemplate = () => props.doc.glyphs[props.char]?.mode !== "custom";

  // ---- pointer handling -------------------------------------------------------

  // ---- resize box ---------------------------------------------------------------

  const pen = () => props.doc.params.weight / 2;
  const selKeys = createMemo(() => new Set(sel().map((x) => x.p + ":" + x.n)));
  /** the box covers the whole glyph: in resize mode, while ⌘ is held, or when writing */
  const scopeAll = () => !!props.transformAll || (metaDown() && (sel().length < 2 || props.mode === "write"));
  const boxInfo = createMemo<{ box: Bounds; inset: number; all: boolean } | null>(() => {
    const g = glyph();
    if (!g) return null;
    const m = mode();
    if (m?.k === "xform") return { box: currentBox(m), inset: m.inset, all: !m.scope };
    if (m && m.k !== "pan" && m.k !== "pinch") return null;
    const strokes = g.skeleton.some((p) => p.kind === "stroke");
    if (scopeAll()) return g.bounds ? { box: g.bounds, inset: strokes ? pen() : 0, all: true } : null;
    if (props.tool !== "select" || props.mode !== "edit" || sel().length < 2) return null;
    const keys = selKeys();
    const parts: GlyphPath[] = [];
    g.skeleton.forEach((path, pi) => {
      const picked = path.nodes.filter((_, ni) => keys.has(pi + ":" + ni));
      if (!picked.length) return;
      parts.push(picked.length === path.nodes.length ? path : { ...path, closed: false, nodes: picked.map((n) => ({ x: n.x, y: n.y })) });
    });
    const box = pathsInkBounds(parts, pen());
    return box ? { box, inset: parts.some((p) => p.kind === "stroke") ? pen() : 0, all: false } : null;
  });
  // during a resize the box follows the glyph as it is redrawn
  const currentBox = (m: Extract<Mode, { k: "xform" }>): Bounds => {
    const g = glyph();
    if (!m.scope) return g?.bounds ?? m.box0;
    const parts: GlyphPath[] = [];
    g?.skeleton.forEach((path, pi) => {
      const picked = path.nodes.filter((_, ni) => m.scope!.has(pi + ":" + ni));
      if (picked.length) parts.push(picked.length === path.nodes.length ? path : { ...path, closed: false, nodes: picked.map((n) => ({ x: n.x, y: n.y })) });
    });
    return pathsInkBounds(parts, pen()) ?? m.box0;
  };

  const snapFor = (scope: Set<string> | null): SnapSet => {
    const ys: Cand[] = metricCands(props.doc);
    let xs: Cand[] = [];
    const g = glyph();
    if (scope && g) {
      // the rest of the glyph: its parts' edges and centres
      const parts: Bounds[] = [];
      g.skeleton.forEach((path, pi) => {
        const rest = path.nodes.filter((_, ni) => !scope.has(pi + ":" + ni));
        if (!rest.length) return;
        const b = pathsInkBounds([rest.length === path.nodes.length ? path : { ...path, closed: false, nodes: rest.map((n) => ({ x: n.x, y: n.y })) }], path.kind === "stroke" ? pen() : 0);
        if (b) parts.push(b);
      });
      const pc = partCands(parts);
      xs = pc.xs;
      ys.push(...pc.ys);
    }
    return { xs, ys, threshold: 7 / view().s };
  };

  const startXform = (e: PointerEvent, handle: Handle) => {
    const info = boxInfo();
    if (!info) return false;
    const scope = info.all ? null : new Set(selKeys());
    const pt = local(e);
    const snap = snapFor(scope);
    // a single bar or dot can sit centred on a line
    snap.middleToLines = info.box.maxY - info.box.minY <= info.inset * 2 + 30;
    setMode({ k: "xform", id: e.pointerId, sx: pt[0], sy: pt[1], base: basePaths(), handle, box0: info.box, inset: info.inset, scope, snap });
    return true;
  };

  const insideBox = (pt: Vec) => {
    const info = boxInfo();
    if (!info) return false;
    const [x, y] = toUnits(pt);
    const pad = 6 / view().s;
    return x >= info.box.minX - pad && x <= info.box.maxX + pad && y >= info.box.minY - pad && y <= info.box.maxY + pad;
  };

  /** whether the running gesture was started by a finger */
  let modeByTouch = false;

  const onDown = (e: PointerEvent) => {
    if (e.pointerType === "pen") setPenOnly(true);
    const pt = local(e);
    if (e.pointerType === "touch") {
      const running = mode();
      // a palm resting on the screen while the pencil draws
      if (running && running.k !== "pinch" && !modeByTouch) return;
      touches.set(e.pointerId, pt);
      if (touches.size === 2) {
        moves.flush();
        // a second finger turns whatever the first one started into pinch and pan
        if (running) {
          if (running.k === "drag" || running.k === "handle" || running.k === "erase" || running.k === "pen") commit();
          setMode(null);
        }
        const [a, b] = [...touches.values()];
        const v = view();
        modeByTouch = true;
        setMode({ k: "pinch", d0: Math.hypot(a[0] - b[0], a[1] - b[1]), cx0: (a[0] + b[0]) / 2, cy0: (a[1] + b[1]) / 2, s0: v.s, ox0: v.ox, oy0: v.oy });
        return;
      }
      if (touches.size > 2) return;
      // with a pencil around, a single finger pans instead of drawing
      if (penOnly()) {
        const v = view();
        capture(host, e.pointerId);
        modeByTouch = true;
        setMode({ k: "pan", id: e.pointerId, sx: pt[0], sy: pt[1], ox: v.ox, oy: v.oy });
        return;
      }
    }
    modeByTouch = e.pointerType === "touch";
    if (e.button === 1 || spaceDown()) {
      const v = view();
      capture(host, e.pointerId);
      setMode({ k: "pan", id: e.pointerId, sx: pt[0], sy: pt[1], ox: v.ox, oy: v.oy });
      return;
    }
    if (e.button !== 0) return;
    e.preventDefault();
    capture(host, e.pointerId);
    const target = e.target as SVGElement;
    const tool = props.tool;
    if (e.metaKey || e.ctrlKey) setMetaDown(true);

    if (target.dataset?.k === "xf") {
      startXform(e, target.dataset.h as Handle);
      return;
    }
    if (props.transformAll || e.metaKey || e.ctrlKey) {
      if (insideBox(pt) && startXform(e, "move")) return;
      if (props.transformAll) return;
    }

    if (tool === "draw") {
      const [x, y] = toSkel(pt);
      setMode({ k: "draw", id: e.pointerId, pts: [{ x, y, p: e.pointerType === "pen" ? e.pressure : undefined }], screen: [pt], touch: e.pointerType === "touch", t0: Date.now() });
      return;
    }
    if (tool === "erase") {
      setMode({ k: "erase", id: e.pointerId });
      eraseAt(pt);
      return;
    }
    if (tool === "pen") {
      penDown(e, pt);
      return;
    }
    // select
    const k = target.dataset?.k;
    const dragPoint = (p: number, n: number, next: Sel[]) => {
      const g = glyph();
      const dn = g?.skeleton[p]?.nodes[n];
      const others: Cand[] = [];
      const othersY: Cand[] = [];
      g?.skeleton.forEach((path, pi) => path.nodes.forEach((o, oi) => {
        if (pi === p && oi === n) return;
        others.push({ at: o.x });
        othersY.push({ at: o.y });
      }));
      setMode({
        k: "drag", id: e.pointerId, sx: pt[0], sy: pt[1], base: basePaths(), sel: next, moved: false,
        anchor: dn ? [dn.x, dn.y] : undefined,
        snap: { xs: others, ys: [...metricCands(props.doc).filter((c) => !c.middleOnly), ...othersY], threshold: 6 / view().s },
      });
    };
    if (k === "node") {
      const p = Number(target.dataset.p), n = Number(target.dataset.n);
      const already = sel().some((s) => s.p === p && s.n === n);
      let next = sel();
      if (e.shiftKey) next = already ? sel().filter((s) => !(s.p === p && s.n === n)) : [...sel(), { p, n }];
      else if (!already) next = [{ p, n }];
      setSel(next);
      if (next.length >= 2) startXform(e, "move");
      else dragPoint(p, n, next);
      return;
    }
    // a press on a stroke's line or its ink grabs that whole stroke
    if (!k || k === "path") {
      const hit = k === "path" ? Number(target.dataset.p) : strokeAt(pt);
      if (hit >= 0) {
        const nodes = (glyph()?.skeleton[hit]?.nodes ?? []).map((_, n) => ({ p: hit, n }));
        const keys = new Set(sel().map((x) => x.p + ":" + x.n));
        const already = nodes.every((x) => keys.has(x.p + ":" + x.n));
        const next = e.shiftKey ? [...sel(), ...nodes.filter((x) => !keys.has(x.p + ":" + x.n))] : already ? sel() : nodes;
        setSel(next);
        if (next.length >= 2) startXform(e, "move");
        else if (next.length === 1) dragPoint(next[0].p, next[0].n, next);
        return;
      }
    }
    if (!(e.target as Element).closest("[data-k]") && sel().length >= 2 && insideBox(pt)) {
      startXform(e, "move");
      return;
    }
    if (k === "hi" || k === "ho") {
      setMode({ k: "handle", id: e.pointerId, sx: pt[0], sy: pt[1], base: basePaths(), p: Number(target.dataset.p), n: Number(target.dataset.n), h: k });
      return;
    }
    setMode({ k: "marquee", id: e.pointerId, x0: pt[0], y0: pt[1], x1: pt[0], y1: pt[1], add: e.shiftKey });
  };

  const onMove = (e: PointerEvent) => {
    const m = mode();
    if (!m) return;
    const rect = host.getBoundingClientRect();
    const pt: Vec = [e.clientX - rect.left, e.clientY - rect.top];
    if (e.pointerType === "touch" && touches.has(e.pointerId)) touches.set(e.pointerId, pt);
    if (m.k === "pinch") {
      if (touches.size < 2) return;
      const [a, b] = [...touches.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2;
      const ns = Math.max(0.04, Math.min(8, m.s0 * (d / (m.d0 || 1))));
      const ux = (m.cx0 - m.ox0) / m.s0, uy = (m.oy0 - m.cy0) / m.s0;
      setView({ s: ns, ox: cx - ux * ns, oy: cy + uy * ns });
      return;
    }
    if ("id" in m && m.id !== e.pointerId) return;
    switch (m.k) {
      case "pan":
        setView({ ...view(), ox: m.ox + pt[0] - m.sx, oy: m.oy + pt[1] - m.sy });
        break;
      case "draw": {
        const samples = e.getCoalescedEvents?.();
        const evs = samples?.length ? samples : [e];
        const pts = [...m.pts];
        const screen = [...m.screen];
        for (const ev of evs) {
          const lp: Vec = [ev.clientX - rect.left, ev.clientY - rect.top];
          const last = screen[screen.length - 1];
          if (Math.hypot(lp[0] - last[0], lp[1] - last[1]) < 1.2) continue;
          const [x, y] = toSkel(lp);
          pts.push({ x, y, p: ev.pointerType === "pen" ? ev.pressure : undefined });
          screen.push(lp);
        }
        setMode({ ...m, pts, screen });
        break;
      }
      case "drag": {
        const s = view().s;
        let dx = (pt[0] - m.sx) / s, dy = -(pt[1] - m.sy) / s;
        if (!m.moved && Math.hypot(pt[0] - m.sx, pt[1] - m.sy) < 3) return;
        if (!m.moved) setMode({ ...m, moved: true });
        if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
        if (m.anchor && m.snap) {
          const gs: Guide[] = [];
          const near = (v: number, cands: Cand[]) => cands.reduce<Cand | null>((b, c) => (Math.abs(c.at - v) <= m.snap!.threshold && (!b || Math.abs(c.at - v) < Math.abs(b.at - v)) ? c : b), null);
          const cy = near(m.anchor[1] + dy, m.snap.ys);
          if (cy) { dy = cy.at - m.anchor[1]; gs.push({ axis: "y", at: cy.at, label: cy.label }); }
          const cx = near(m.anchor[0] + dx, m.snap.xs);
          if (cx) { dx = cx.at - m.anchor[0]; gs.push({ axis: "x", at: cx.at, label: cx.label }); }
          setGuides(gs);
        }
        const [kx, ky] = inverseDelta(props.doc.params, dx, dy);
        const set = new Set(m.sel.map((s) => s.p + ":" + s.n));
        const next = m.base.map((path, pi) => ({
          ...path,
          nodes: path.nodes.map((node, ni) => (set.has(pi + ":" + ni) ? { ...node, x: Math.round((node.x + kx) * 10) / 10, y: Math.round((node.y + ky) * 10) / 10 } : node)),
        }));
        editPaths(props.char, () => next, "edit", { transient: true });
        break;
      }
      case "xform": {
        const s = view().s;
        const { box, guides: gs } = dragBox(m.box0, m.handle, (pt[0] - m.sx) / s, -(pt[1] - m.sy) / s, { shift: e.shiftKey, fromCenter: e.altKey }, m.snap);
        setGuides(gs);
        const map = boxMap(m.box0, box, m.inset);
        const next = mapPaths(m.base, (pi, ni) => !m.scope || m.scope.has(pi + ":" + ni), map, props.doc.params);
        editPaths(props.char, () => next, "edit", { transient: true });
        break;
      }
      case "handle": {
        const s = view().s;
        const [kx, ky] = inverseDelta(props.doc.params, (pt[0] - m.sx) / s, -(pt[1] - m.sy) / s);
        const next = m.base.map((path, pi) =>
          pi !== m.p
            ? path
            : {
                ...path,
                nodes: path.nodes.map((node, ni) => {
                  if (ni !== m.n) return node;
                  const h = node[m.h] ?? [0, 0];
                  const nh: Vec = [Math.round((h[0] + kx) * 10) / 10, Math.round((h[1] + ky) * 10) / 10];
                  const out: PathNode = { ...node, [m.h]: nh };
                  const other = m.h === "hi" ? "ho" : "hi";
                  const o = node[other];
                  if (o && node.corner !== true && !e.altKey) {
                    const l = Math.hypot(o[0], o[1]);
                    const nl = Math.hypot(nh[0], nh[1]) || 1;
                    out[other] = [(-nh[0] / nl) * l, (-nh[1] / nl) * l];
                  }
                  return out;
                }),
              },
        );
        editPaths(props.char, () => next, "edit", { transient: true });
        break;
      }
      case "marquee":
        setMode({ ...m, x1: pt[0], y1: pt[1] });
        break;
      case "erase":
        eraseAt(pt);
        break;
      case "pen": {
        const s = view().s;
        if (Math.hypot(pt[0] - m.sx, pt[1] - m.sy) < 4) return;
        const [kx, ky] = inverseDelta(props.doc.params, (pt[0] - m.sx) / s, -(pt[1] - m.sy) / s);
        editPaths(props.char, (paths) =>
          paths.map((path, pi) =>
            pi !== m.p ? path : { ...path, nodes: path.nodes.map((node, ni) => (ni !== m.n ? node : { ...node, ho: [kx, ky], hi: [-kx, -ky], corner: false })) },
          ), "edit", { transient: true });
        break;
      }
    }
  };

  const moves = frameUpdate((e: PointerEvent) => batch(() => onMove(e)));
  const pointerMove = (e: PointerEvent) => {
    const m = mode();
    if (!m) return;
    if (m.k === "drag" || m.k === "xform" || m.k === "handle") {
      if (m.id === e.pointerId) moves.schedule(e);
    } else onMove(e);
  };

  const onUp = (e: PointerEvent) => {
    if (mode()?.k !== "pinch") {
      const active = mode();
      if (active && "id" in active && active.id === e.pointerId) moves.flush();
    }
    touches.delete(e.pointerId);
    const m = mode();
    if (!m) return;
    if (m.k === "pinch") {
      if (touches.size < 2) setMode(null);
      return;
    }
    if (m.id !== e.pointerId) return;
    setMode(null);
    setGuides([]);
    if (m.k === "draw") {
      if (e.type === "pointercancel") return;
      const tol = Math.max(2.5, Math.min(8, 2.2 / view().s));
      const stroke = strokeFromInk(m.pts, tol, Math.max(6, 4 / view().s));
      if (!stroke) return;
      const replace = props.mode === "write" && isTemplate();
      editPaths(props.char, (paths) => [...(replace ? [] : paths), stroke], "hand");
      play("stroke");
      props.onStroke?.();
      return;
    }
    if (m.k === "marquee") {
      const x0 = Math.min(m.x0, m.x1), x1 = Math.max(m.x0, m.x1), y0 = Math.min(m.y0, m.y1), y1 = Math.max(m.y0, m.y1);
      if (x1 - x0 < 3 && y1 - y0 < 3) {
        if (!m.add) setSel([]);
        return;
      }
      const found: Sel[] = [];
      glyph()?.skeleton.forEach((path, p) => {
        if (path.id.startsWith("mark")) return;
        path.nodes.forEach((n, i) => {
          const sx = X(n.x), sy = Y(n.y);
          if (sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1) found.push({ p, n: i });
        });
      });
      setSel(m.add ? [...sel(), ...found] : found);
      return;
    }
    commit();
  };

  // ---- tools --------------------------------------------------------------------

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

  const penDown = (e: PointerEvent, pt: Vec) => {
    const [x, y] = toSkel(pt);
    const node: PathNode = { x: Math.round(x), y: Math.round(y) };
    const active = penPath();
    const paths = basePaths();
    if (active != null && paths[active]) {
      const first = paths[active].nodes[0];
      if (paths[active].nodes.length >= 2 && Math.hypot(X(first.x) - pt[0], Y(first.y) - pt[1]) < 12) {
        editPaths(props.char, (ps) => ps.map((p, i) => (i === active ? { ...p, closed: true } : p)));
        setPenPath(null);
        return;
      }
      const n = paths[active].nodes.length;
      editPaths(props.char, (ps) => ps.map((p, i) => (i === active ? { ...p, nodes: [...p.nodes, node] } : p)), "edit", { transient: true });
      setSel([{ p: active, n }]);
      setMode({ k: "pen", id: e.pointerId, sx: pt[0], sy: pt[1], p: active, n });
      return;
    }
    const p = paths.length;
    editPaths(props.char, (ps) => [...ps, { id: uid(), kind: "stroke", closed: false, nodes: [node] }], "edit", { transient: true });
    setPenPath(p);
    setSel([{ p, n: 0 }]);
    setMode({ k: "pen", id: e.pointerId, sx: pt[0], sy: pt[1], p, n: 0 });
  };

  const deleteSelected = () => {
    const s = sel();
    if (!s.length) return;
    const set = new Set(s.map((x) => x.p + ":" + x.n));
    editPaths(props.char, (paths) =>
      paths
        .map((path, pi) => {
          const nodes = path.nodes.filter((_, ni) => !set.has(pi + ":" + ni));
          return { ...path, nodes, closed: path.closed && nodes.length >= 3 };
        })
        .filter((p) => p.nodes.length > 0),
    );
    setSel([]);
  };

  const nudge = (dx: number, dy: number) => {
    const s = sel();
    if (!s.length) return;
    const set = new Set(s.map((x) => x.p + ":" + x.n));
    const [kx, ky] = inverseDelta(props.doc.params, dx, dy);
    editPaths(props.char, (paths) =>
      paths.map((path, pi) => ({ ...path, nodes: path.nodes.map((n, ni) => (set.has(pi + ":" + ni) ? { ...n, x: Math.round((n.x + kx) * 10) / 10, y: Math.round((n.y + ky) * 10) / 10 } : n)) })),
    );
  };

  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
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
      const all: Sel[] = [];
      glyph()?.skeleton.forEach((p, pi) => !p.id.startsWith("mark") && p.nodes.forEach((_, n) => all.push({ p: pi, n })));
      setSel(all);
    }
  };

  const toggleCorner = (p: number, n: number) => {
    editPaths(props.char, (paths) =>
      paths.map((path, pi) => {
        if (pi !== p) return path;
        const nodes = path.nodes.map((node, ni) => {
          if (ni !== n) return node;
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
          return { ...node, corner: false, hi: prev ? ([-ux * li, -uy * li] as Vec) : undefined, ho: next ? ([ux * lo, uy * lo] as Vec) : undefined };
        });
        return { ...path, nodes };
      }),
    );
  };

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

  const selSet = createMemo(() => new Set(sel().map((s) => s.p + ":" + s.n)));
  const activePaths = createMemo(() => new Set(sel().map((s) => s.p)));
  const totalNodes = createMemo(() => glyph()?.skeleton.reduce((s, p) => s + p.nodes.length, 0) ?? 0);
  const showHandlesFor = (p: number) => totalNodes() <= 40 || activePaths().has(p);
  const nodeR = coarse ? 6 : 4.5;
  const hitR = coarse ? 16 : 9;

  const liveD = () => {
    const m = mode();
    if (m?.k !== "draw" || m.screen.length < 1) return "";
    const s = m.screen;
    if (s.length === 1) return `M${s[0][0]} ${s[0][1]}l0.1 0`;
    return "M" + s.map((p) => p[0].toFixed(1) + " " + p[1].toFixed(1)).join("L");
  };

  const sidebearings = createMemo(() => {
    const g = glyph();
    const gl = props.doc.glyphs[props.char];
    if (!g?.bounds || !gl) return null;
    const sp = props.doc.params.spacing;
    return { l: g.bounds.minX - sp - gl.lsb, r: g.bounds.maxX + sp + gl.rsb };
  });

  return (
    <div
      ref={host}
      class="editor"
      data-tool={props.tool}
      classList={{ dragging: mode()?.k === "drag" || mode()?.k === "pan" || mode()?.k === "handle" || mode()?.k === "xform", "xf-ready": !!boxInfo() && (metaDown() || !!props.transformAll) }}
      onPointerDown={onDown}
      onPointerMove={pointerMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onContextMenu={(e) => e.preventDefault()}
    >
      <svg>
        <Show when={props.showGhost && props.char !== " "}>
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
                      <Show when={showHandlesFor(pi()) && node.hi && (node.hi[0] || node.hi[1])}>
                        <line class="handle-line" x1={X(node.x)} y1={Y(node.y)} x2={X(node.x + node.hi![0])} y2={Y(node.y + node.hi![1])} />
                        <circle class="hnode" cx={X(node.x + node.hi![0])} cy={Y(node.y + node.hi![1])} r={nodeR - 1} />
                        <circle class="node-hit" data-k="hi" data-p={pi()} data-n={ni()} cx={X(node.x + node.hi![0])} cy={Y(node.y + node.hi![1])} r={hitR} />
                      </Show>
                      <Show when={showHandlesFor(pi()) && node.ho && (node.ho[0] || node.ho[1])}>
                        <line class="handle-line" x1={X(node.x)} y1={Y(node.y)} x2={X(node.x + node.ho![0])} y2={Y(node.y + node.ho![1])} />
                        <circle class="hnode" cx={X(node.x + node.ho![0])} cy={Y(node.y + node.ho![1])} r={nodeR - 1} />
                        <circle class="node-hit" data-k="ho" data-p={pi()} data-n={ni()} cx={X(node.x + node.ho![0])} cy={Y(node.y + node.ho![1])} r={hitR} />
                      </Show>
                      {node.corner === true || (!node.hi && !node.ho) ? (
                        <rect class="node" classList={{ sel: selSet().has(pi() + ":" + ni()) }} x={X(node.x) - nodeR} y={Y(node.y) - nodeR} width={nodeR * 2} height={nodeR * 2} />
                      ) : (
                        <circle class="node smooth" classList={{ sel: selSet().has(pi() + ":" + ni()) }} cx={X(node.x)} cy={Y(node.y)} r={nodeR + 0.5} />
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
        <Show when={boxInfo()}>
          {(bi) => {
            const r = () => ({ x0: X(bi().box.minX), x1: X(bi().box.maxX), y0: Y(bi().box.maxY), y1: Y(bi().box.minY) });
            const pos = (h: Handle): Vec => {
              const { x0, x1, y0, y1 } = r();
              return [h.includes("w") ? x0 : h.includes("e") ? x1 : (x0 + x1) / 2, h.includes("n") ? y0 : h.includes("s") ? y1 : (y0 + y1) / 2];
            };
            const cursor = (h: Handle) => (h === "n" || h === "s" ? "ns-resize" : h === "e" || h === "w" ? "ew-resize" : h === "nw" || h === "se" ? "nwse-resize" : "nesw-resize");
            const hit = coarse ? 22 : 12;
            return (
              <g class="xf">
                <rect class="xf-box" x={r().x0} y={r().y0} width={Math.max(1, r().x1 - r().x0)} height={Math.max(1, r().y1 - r().y0)} />
                <text class="xf-size" x={r().x0} y={r().y1 + 16}>
                  {Math.round(bi().box.maxX - bi().box.minX)} × {Math.round(bi().box.maxY - bi().box.minY)}
                </text>
                <For each={HANDLES}>
                  {(h) => (
                    <>
                      <rect class="xf-handle" x={pos(h)[0] - 4.5} y={pos(h)[1] - 4.5} width={9} height={9} />
                      <rect class="xf-hit" data-k="xf" data-h={h} x={pos(h)[0] - hit / 2} y={pos(h)[1] - hit / 2} width={hit} height={hit} style={{ cursor: cursor(h) }} />
                    </>
                  )}
                </For>
              </g>
            );
          }}
        </Show>
        <For each={guides()}>
          {(g) =>
            g.axis === "y" ? (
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
        <Show when={mode()?.k === "marquee"}>
          {(() => {
            const m = mode() as Extract<Mode, { k: "marquee" }>;
            return <rect class="marquee" x={Math.min(m.x0, m.x1)} y={Math.min(m.y0, m.y1)} width={Math.abs(m.x1 - m.x0)} height={Math.abs(m.y1 - m.y0)} />;
          })()}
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
