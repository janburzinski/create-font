import { For, Show, createMemo, createSignal } from "solid-js";
import type { FontDoc } from "../types/font";
import { CHARSET } from "../constants/charset";
import { PANGRAMS } from "../constants/charset";
import { compileGlyph } from "../lib/compile";
import { liveFamily } from "../lib/store";
import { downloadFont, fileName } from "../lib/otf";
import { fontNames } from "../lib/font-info";
import { FontInfoDialog } from "../components/FontInfo";
import { RulerSlider } from "../components/ui/RulerSlider";
import { Icon } from "../components/ui/Icon";
import { play } from "../lib/sound";
import { KerningPanel } from "../components/KerningPanel";

export function TestView(props: { doc: FontDoc }) {
  const [text, setText] = createSignal(PANGRAMS[1] + "\n" + PANGRAMS[2]);
  const [size, setSize] = createSignal(64);
  const [leading, setLeading] = createSignal(1.2);
  const [tracking, setTracking] = createSignal(0);
  const font = () => (liveFamily() ? `"${liveFamily()}", var(--sans)` : "var(--sans)");
  const missing = createMemo(() => CHARSET.filter((c) => !compileGlyph(props.doc, c)?.contours.length));
  const names = createMemo(() => fontNames(props.doc));
  const [infoOpen, setInfoOpen] = createSignal(false);

  return (
    <div class="test">
      <div class="test-inner">
        <div class="panel export-card">
          <div>
            <div style={{ "font-weight": 500 }}>{names().family} <span class="muted">{names().style}</span></div>
            <div class="help">{CHARSET.length - missing().length} of {CHARSET.length} glyphs · <span class="mono">{fileName(props.doc)}</span> · OpenType, works in Figma, Word, Keynote and on the web</div>
          </div>
          <div class="export-actions">
            <button class="btn btn-lg" onClick={() => setInfoOpen(true)} aria-haspopup="dialog">Font info</button>
            <button class="btn btn-primary btn-lg" data-silent onClick={() => { downloadFont(props.doc); play("success"); }}><Icon name="download" /> Download .otf</button>
          </div>
        </div>
        <FontInfoDialog doc={props.doc} open={infoOpen()} onClose={() => setInfoOpen(false)} />
        <div class="test-controls">
          <RulerSlider label="Size" value={size()} min={12} max={200} step={1} unit="px" def={64} onInput={setSize} />
          <RulerSlider label="Line height" value={leading()} min={0.8} max={2} step={0.05} def={1.2} onInput={setLeading} />
          <RulerSlider label="Tracking" value={tracking()} min={-0.1} max={0.3} step={0.005} unit="em" def={0} onInput={setTracking} />
          <div class="stack">
            <For each={PANGRAMS}>{(p) => <button class="btn btn-sm" onClick={() => setText(p)}>{p.split(" ")[0]}…</button>}</For>
          </div>
        </div>
        <textarea
          class="tester"
          aria-label="Type to test your font"
          spellcheck={false}
          value={text()}
          ref={(el) => {
            const grow = () => {
              el.style.height = "auto";
              el.style.height = el.scrollHeight + 2 + "px";
            };
            queueMicrotask(grow);
            // only a change of width can change the wrapping; growing must not retrigger it
            let lastWidth = 0;
            new ResizeObserver(([entry]) => {
              const w = Math.round(entry.contentRect.width);
              if (w === lastWidth) return;
              lastWidth = w;
              requestAnimationFrame(grow);
            }).observe(el);
          }}
          onInput={(e) => {
            setText(e.currentTarget.value);
            const el = e.currentTarget;
            el.style.height = "auto";
            el.style.height = el.scrollHeight + 2 + "px";
          }}
          style={{ "font-family": font(), "font-size": `${size()}px`, "line-height": String(leading()), "letter-spacing": `${tracking()}em` }}
        />
        <div class="waterfall">
          <div class="label">Waterfall</div>
          <For each={[12, 16, 24, 36, 56]}>
            {(s) => (
              <div class="waterfall-row">
                <span class="mono">{s}px</span>
                <span style={{ "font-family": font(), "font-size": `${s}px` }}>{text().split("\n")[0] || PANGRAMS[0]}</span>
              </div>
            )}
          </For>
        </div>
        <KerningPanel doc={props.doc} />
        <div style={{ display: "grid", gap: "10px" }}>
          <div class="label">Character set</div>
          <div class="charmap">
            <For each={CHARSET}>
              {(c) => (
                <div classList={{ miss: missing().includes(c) }} style={{ "font-family": missing().includes(c) ? undefined : font() }} title={missing().includes(c) ? `“${c}” is missing` : c}>
                  <Show when={!missing().includes(c)} fallback={<span>{c} –</span>}>{c}</Show>
                </div>
              )}
            </For>
          </div>
        </div>
      </div>
    </div>
  );
}
