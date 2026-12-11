import { For, Show, createMemo, createSignal } from "solid-js";
import type { FontDoc } from "../../types/font";
import { contoursToD, layoutText } from "../../lib/glyphs/compile";
import { kernClass, pairKern, pairKey } from "../../lib/glyphs/kerning";
import { commit, setKernAdjustment } from "../../lib/data/store";
import { RulerSlider } from "../ui/RulerSlider";
import { Icon } from "../ui/Icon";

const COMMON = ["AV", "To", "Ty", "Yo", "LT", "P.", "r.", "Wa"];
const signed = (v: number) => (v > 0 ? "+" + v : v < 0 ? "−" + -v : "0");

/** Fine-tune one pair on top of the automatic kerning, and see the pairs adjusted so far. */
export function KerningPanel(props: { doc: FontDoc }) {
  const [pair, setPair] = createSignal("To");
  const chars = () => Array.from(pair()).slice(0, 2);
  const classes = createMemo(() => {
    const [l, r] = chars();
    return l && r ? [kernClass(props.doc, l), kernClass(props.doc, r)] as const : null;
  });
  const key = () => (classes() ? pairKey(...classes()!) : null);
  const manual = () => (key() ? props.doc.kerning?.[key()!] ?? 0 : 0);
  const total = () => (chars().length === 2 ? pairKern(props.doc, chars()[0], chars()[1]) : 0);
  const sample = createMemo(() => {
    const [l, r] = chars();
    if (!l || !r) return null;
    const upper = /\p{Lu}/u.test(l + r);
    const text = upper ? `H${l}${r}H O${l}${r}O` : `n${l}${r}n o${l}${r}o`;
    const { items, width } = layoutText(props.doc, text, pairKern);
    const m = props.doc.metrics;
    const top = m.ascender + 80, bottom = m.descender - 40;
    const d = items.map((it) => (it.glyph ? contoursToD(it.glyph.contours, it.glyph.dx + it.x) : "")).join("");
    return { d, vb: `-40 ${-top} ${width + 80} ${top - bottom}` };
  });
  const adjusted = createMemo(() => Object.entries(props.doc.kerning ?? {}).sort(([a], [b]) => a.localeCompare(b)));

  return (
    <section class="panel kern-card" aria-labelledby="kern-title">
      <header class="kern-head">
        <h2 id="kern-title" class="label">Kerning</h2>
        <div class="kern-common">
          <For each={COMMON}>{(p) => <button class="btn btn-sm" aria-pressed={pair() === p} onClick={() => setPair(p)}>{p}</button>}</For>
        </div>
      </header>
      <div class="kern-body">
        <label class="kern-pair">
          <span class="name">Pair</span>
          <input class="input mono" value={pair()} maxLength={4} spellcheck={false} autocomplete="off"
            onInput={(e) => setPair(Array.from(e.currentTarget.value).slice(0, 2).join(""))} />
        </label>
        <Show when={sample()} fallback={<div class="kern-sample empty">Type two characters</div>}>
          {(s) => (
            <svg class="kern-sample" viewBox={s().vb} preserveAspectRatio="xMidYMid meet" aria-label={`${pair()} in context`} role="img">
              <path d={s().d} />
            </svg>
          )}
        </Show>
        <div class="kern-adjust">
          <RulerSlider label="Adjust" value={manual()} min={-200} max={200} step={5} def={0}
            onInput={(v) => key() && setKernAdjustment(key()!, v, { transient: true })} onCommit={commit} />
          <div class="kern-readout mono">
            <span>automatic {signed(total() - manual())}</span>
            <span>total {signed(total())}</span>
          </div>
        </div>
      </div>
      <Show when={adjusted().length}>
        <div class="kern-list" aria-label="Pairs adjusted by hand">
          <For each={adjusted()}>
            {([k, v]) => (
              <span class="kern-chip">
                <button class="kern-chip-pair mono" onClick={() => setPair(k)} title="Edit this pair">{k} <span class="faint">{signed(v)}</span></button>
                <button class="btn btn-ghost btn-icon btn-sm" aria-label={`Reset ${k}`} onClick={() => setKernAdjustment(k, 0)}><Icon name="x" /></button>
              </span>
            )}
          </For>
        </div>
      </Show>
    </section>
  );
}
