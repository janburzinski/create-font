import { For, Show, createMemo, createSignal } from "solid-js";
import type { FontDoc, GlyphPath, Vec } from "../../types/font";
import type { GlyphAction } from "../../types/editor";
import { editablePaths, resolveSkeleton } from "../../lib/glyphs/compile";
import { forwardPoint } from "../../lib/glyphs/geometry";
import { editNodeAt } from "../../lib/glyphs/transform";
import { editPaths, setGlyph, setParam } from "../../lib/data/store";
import {
  bowlCurves, bowlDot, bowlShapeAt, cornerDot, cornerRadiusAt, cornerRadiusOf, roundnessFactor, roundnessForFactor, shapeBowl, sharpCorners
} from "../../lib/glyphs/rounding";
import type { SharpCorner, BowlCurve } from "../../types/glyphs";

/** Gap between a sharp corner and its dot at radius 0, in screen pixels. */
const CORNER_INSET_PX = 16;

interface Context {
  doc: () => FontDoc;
  char: () => string;
  /** strokes whose dots are shown: the ones with a selected point */
  paths: () => ReadonlySet<number>;
  scale: () => number;
  X: (x: number) => number;
  Y: (y: number) => number;
  toSkel: (screen: Vec) => Vec;
  nodeR: number;
  hitR: number;
}

type Dot = { kind: "corner"; c: SharpCorner; at: Vec } | { kind: "bowl"; c: BowlCurve; at: Vec };

const stripCornerRounds = (paths: GlyphPath[]) =>
  paths.map((path) => path.nodes.some((n) => n.round !== undefined)
    ? { ...path, nodes: path.nodes.map(({ round: _round, ...node }) => node) }
    : path);

/**
 * Dots for rounding a letter: one inside each sharp corner and one on each bowl curve.
 * Dragging rounds every corner (or every curve) at once; holding Shift when the drag starts changes just that one.
 */
export function createRoundingHandles(ctx: Context) {
  const [label, setLabel] = createSignal<{ at: Vec; text: string } | null>(null);
  const inset = () => CORNER_INSET_PX / ctx.scale();
  const screen = (p: Vec): Vec => {
    const [x, y] = forwardPoint(ctx.doc().params, p[0], p[1]);
    return [ctx.X(x), ctx.Y(y)];
  };

  const dots = createMemo<Dot[]>(() => {
    const shown = ctx.paths();
    if (!shown.size) return [];
    const doc = ctx.doc();
    const skeleton = resolveSkeleton(doc, ctx.char()) ?? [];
    const glyph = doc.glyphs[ctx.char()];
    const corners = sharpCorners(skeleton).filter((c) => shown.has(c.path))
      .map((c): Dot => ({ kind: "corner", c, at: cornerDot(c, cornerRadiusOf(glyph, skeleton[c.path].nodes[c.node]), inset()) }));
    const bowls = bowlCurves(skeleton).filter((c) => shown.has(c.path)).map((c): Dot => ({ kind: "bowl", c, at: bowlDot(c) }));
    return [...corners, ...bowls];
  });

  /** The drag for a dot, or null when the press wasn't on one. */
  const start = (e: PointerEvent, target: SVGElement): GlyphAction | null => {
    const dot = dots()[Number(target.dataset.i)];
    if (!dot) return null;
    const doc = ctx.doc(), char = ctx.char();
    const single = e.shiftKey;
    const glyph = doc.glyphs[char];
    const base = editablePaths(doc, char);
    const show = (text: string, at: Vec) => setLabel({ at, text });
    const transient = { transient: true } as const;

    if (dot.kind === "corner") {
      const { c } = dot;
      return { kind: "edit", framed: true, apply: (_, next) => {
        const r = cornerRadiusAt(c, ctx.toSkel(next), inset());
        if (single) editPaths(char, () => editNodeAt(base, { p: c.path, n: c.node }, (node) => ({ ...node, round: r })), "edit", transient);
        else if (glyph) setGlyph(char, { ...glyph, cornerRadius: r || undefined, paths: stripCornerRounds(glyph.paths) }, transient);
        show(single ? `this corner · ${r}` : `all corners · ${r}`, screen(cornerDot(c, r, inset())));
      } };
    }

    const { c } = dot;
    const followsTemplate = glyph?.mode !== "custom";
    // a template letter's curves come from the font-wide Roundness: this curve's shape per unit of it
    const perFactor = c.shape / roundnessFactor(doc.params.roundness);
    const curves = bowlCurves(base);
    return { kind: "edit", framed: true, apply: (_, next) => {
      const shape = bowlShapeAt(c, ctx.toSkel(next));
      if (single) {
        editPaths(char, () => shapeBowl(base, c, shape), "edit", transient);
        show(`this curve · ${Math.round(shape * 100)}%`, screen(bowlDot(c, shape)));
      } else if (followsTemplate) {
        const roundness = roundnessForFactor(shape / perFactor);
        setParam("roundness", roundness, transient);
        show(`Roundness ${roundness.toFixed(2)} · whole font`, screen(bowlDot(c, perFactor * roundnessFactor(roundness))));
      } else {
        editPaths(char, () => curves.reduce((paths, curve) => shapeBowl(paths, curve, shape), base), "edit", transient);
        show(`all curves · ${Math.round(shape * 100)}%`, screen(bowlDot(c, shape)));
      }
    } };
  };

  function Dots() {
    return (
      <g class="round-dots">
        <For each={dots()}>
          {(dot, i) => {
            const at = () => screen(dot.at);
            return (
              <>
                <circle class="round-dot" classList={{ bowl: dot.kind === "bowl" }} cx={at()[0]} cy={at()[1]} r={ctx.nodeR - 0.5} />
                <circle class="round-hit" data-k="round" data-i={i()} cx={at()[0]} cy={at()[1]} r={ctx.hitR}>
                  <title>{dot.kind === "corner" ? "Drag to round every corner · Shift-drag rounds just this one" : "Drag to change how round the curves are · Shift-drag changes just this one"}</title>
                </circle>
              </>
            );
          }}
        </For>
        <Show when={label()}>
          {(l) => <text class="round-label" x={l().at[0] + 12} y={l().at[1] - 10}>{l().text}</text>}
        </Show>
      </g>
    );
  }

  return { Dots, start, end: () => setLabel(null) };
}
