import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import type { FontDoc } from "../types/font";
import { CHARSET_GROUPS } from "../constants/charset";
import { DEFAULT_PARAMS } from "../constants/defaults";
import { contoursToD, layoutText } from "../lib/glyphs/compile";
import { pairKern } from "../lib/glyphs/kerning";
import { TEMPLATES, hasTemplate } from "../lib/glyphs/template";
import { clearGlyph, commit, fitGlyphs, resetGlyph, setParam, undo } from "../lib/data/store";
import { penOnly, selectedChar, setPenOnly, setSelectedChar } from "../lib/app/ui-state";
import { GlyphEditor } from "../components/editor/GlyphEditor";
import { GlyphSvg } from "../components/editor/GlyphSvg";
import { RulerSlider } from "../components/ui/RulerSlider";
import { Segmented } from "../components/ui/Segmented";
import { Icon } from "../components/ui/Icon";

type GroupId = (typeof CHARSET_GROUPS)[number]["id"];

/** What there is to write by hand: accented letters are built from their base letters, so they're left out. */
/** Not written by hand: superscripts, fractions, ™ and the like, and accents on their own (drawn in Glyphs if needed). */
const NOT_WRITTEN = new Set("´¨¯¸ˆ˜¦¬");
const WRITE_GROUPS = CHARSET_GROUPS
  .map((g) => ({ id: g.id as GroupId, label: g.id === "accents" ? "Extra" : g.label, chars: (g.chars as readonly string[]).filter((c) => !TEMPLATES[c]?.ref && !TEMPLATES[c]?.small && !NOT_WRITTEN.has(c)) }))
  .filter((g) => g.chars.length > 0);
/** Every character to write, in one walk from A to the last symbol. */
const SEQUENCE = WRITE_GROUPS.flatMap((g) => g.chars);
const groupOf = (c: string) => WRITE_GROUPS.find((g) => g.chars.includes(c))!;

export function WriteView(props: { doc: FontDoc }) {
  const [ghost, setGhost] = createSignal(true);
  const [resize, setResize] = createSignal(false);
  const [side, setSide] = createSignal(false);
  // an accented letter picked elsewhere opens its base letter, the one you actually write
  const char = createMemo(() => {
    const c = selectedChar();
    const base = TEMPLATES[c]?.ref;
    return SEQUENCE.includes(c) ? c : base && SEQUENCE.includes(base) ? base : SEQUENCE[0];
  });
  // the set follows the letter, so moving on never needs the tabs
  const group = createMemo(() => groupOf(char()));
  const chars = () => group().chars;
  const isHand = (c: string) => {
    const g = props.doc.glyphs[c];
    return g?.mode === "custom" && g.source === "hand" && g.paths.length > 0;
  };
  const done = createMemo(() => SEQUENCE.filter(isHand).length);
  const g = () => props.doc.glyphs[char()];
  const position = () => SEQUENCE.indexOf(char());
  const atEnd = () => position() === SEQUENCE.length - 1;
  const nextGroup = () => (atEnd() ? null : groupOf(SEQUENCE[position() + 1]));

  const step = (dir: 1 | -1) => {
    const i = position();
    setSelectedChar(SEQUENCE[(i + dir + SEQUENCE.length) % SEQUENCE.length]);
  };
  /** The next letter not written by hand yet, after this one (wrapping round). */
  const nextUnwritten = () => {
    for (let k = 1; k <= SEQUENCE.length; k++) {
      const c = SEQUENCE[(position() + k) % SEQUENCE.length];
      if (!isHand(c)) return c;
    }
    return null;
  };

  let strip!: HTMLDivElement;
  createEffect(() => {
    const c = char();
    queueMicrotask(() => {
      const cell = strip?.querySelector<HTMLElement>(`[data-char="${CSS.escape(c)}"]`);
      // scroll only the strip; scrollIntoView would also shift the clipped page around it
      if (cell && strip) {
        const left = cell.offsetLeft - strip.offsetLeft;
        if (left < strip.scrollLeft || left + cell.offsetWidth > strip.scrollLeft + strip.clientWidth) {
          strip.scrollTo({ left: left - strip.clientWidth / 2 + cell.offsetWidth / 2, behavior: "smooth" });
        }
      }
    });
  });

  onMount(() => {
    const kd = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || e.metaKey || e.ctrlKey) return;
      // Tab switches letters only from the page or the pad; on a control it moves focus as usual
      if (e.key === "Tab" && t !== document.body && !t.classList.contains("editor")) return;
      if (e.key === "ArrowRight" || e.key === "Tab" && !e.shiftKey) { e.preventDefault(); step(1); }
      else if (e.key === "ArrowLeft" || e.key === "Tab" && e.shiftKey) { e.preventDefault(); step(-1); }
    };
    window.addEventListener("keydown", kd);
    onCleanup(() => window.removeEventListener("keydown", kd));
  });

  const proofText = () => {
    const id = group().id;
    const sample = id === "upper" ? "HAMBURGEFONTSIV" : id === "digits" ? "0123456789" : id === "punct" ? "Hi! What? (yes), no; ok." : id === "symbols" ? "£12 ± 3° × 2 ÷ 4" : id === "accents" ? "Grüße, Ça va? Łódź, Señor" : "handgloves quickly";
    return sample;
  };
  const proof = createMemo(() => {
    const { items, width } = layoutText(props.doc, proofText(), pairKern);
    const m = props.doc.metrics;
    let d = "";
    for (const it of items) if (it.glyph) d += contoursToD(it.glyph.contours, it.x + it.glyph.dx, 0);
    return { d, vb: `-40 ${-m.ascender - 40} ${width + 80} ${m.ascender - m.descender + 80}` };
  });

  return (
    <div class="write">
      <div class="write-head">
        <Segmented<GroupId>
          label="Character set"
          value={group().id}
          onChange={(v) => {
            // jump to the set, at its first letter still to write
            const set = WRITE_GROUPS.find((x) => x.id === v)!;
            setSelectedChar(set.chars.find((c) => !isHand(c)) ?? set.chars[0]);
          }}
          options={WRITE_GROUPS.map((x) => ({ value: x.id, label: x.label }))}
        />
        <div style={{ flex: 1 }} />
        <span class="mono faint">{done()}/{SEQUENCE.length} written</span>
        <div class="progress" style={{ width: "90px" }}><i style={{ width: `${(done() / SEQUENCE.length) * 100}%` }} /></div>
      </div>

      <div class="write-body" classList={{ "show-side": side() }}>
        <div class="write-pad">
          <div class="editor-toolbar">
            <button class="btn btn-icon" aria-label="Previous letter" onClick={() => step(-1)}><Icon name="left" /></button>
            <div class="write-char" aria-live="polite">{char()}</div>
            <button class="btn btn-icon" aria-label="Next letter" onClick={() => step(1)}><Icon name="right" /></button>
            <div style={{ flex: 1 }} />
            <button class="btn btn-sm" onClick={undo} title="Undo the last stroke"><Icon name="undo" /> Undo</button>
            <button class="btn btn-sm" onClick={() => clearGlyph(char())} disabled={!g()?.paths.length && g()?.mode === "custom"}><Icon name="trash" /> Clear</button>
            <Show when={hasTemplate(char()) && g()?.mode !== "template"}>
              <button class="btn btn-sm hide-sm" onClick={() => resetGlyph(char())} title="Go back to the built-in letter"><Icon name="reset" /> Template</button>
            </Show>
            <button class="btn btn-sm" aria-pressed={resize()} onClick={() => setResize(!resize())} title="Resize and move this letter (or hold ⌘)"><Icon name="fit" /> Resize</button>
            <button class="btn btn-sm hide-sm" aria-pressed={ghost()} onClick={() => setGhost(!ghost())} title="Show a faint letter to trace">Guide</button>
            <button class="btn btn-sm btn-icon side-toggle" aria-pressed={side()} aria-label="Pen and fit settings" onClick={() => setSide(!side())}><Icon name="sliders" /></button>
            <Show when={done() < SEQUENCE.length && nextUnwritten() !== SEQUENCE[position() + 1]}>
              <button class="btn btn-sm hide-sm" onClick={() => { const c = nextUnwritten(); if (c) setSelectedChar(c); }} title="Skip letters you've already written">
                Next to write
              </button>
            </Show>
            <button class="btn btn-primary btn-sm" onClick={() => step(1)} title={atEnd() ? "Back to the first letter" : `Next: ${SEQUENCE[position() + 1]}`}>
              {atEnd() ? "Start over" : nextGroup()!.id !== group().id ? `Next: ${nextGroup()!.label}` : "Next"} <Icon name="right" />
            </button>
          </div>
          <GlyphEditor doc={props.doc} char={char()} tool="draw" mode="write" showGhost={ghost()} transformAll={resize()} />
          <div class="editor-proof">
            <Show when={proof().d} fallback={<div class="help" style={{ height: "100%", display: "grid", "align-items": "center" }}>Letters you write show up here in a sample line.</div>}>
              <svg viewBox={proof().vb} preserveAspectRatio="xMinYMid meet" aria-hidden="true"><path d={proof().d} /></svg>
            </Show>
          </div>
        </div>
        <div class="side-scrim" onClick={() => setSide(false)} />
        <aside class="write-side">
          <div class="side-head">
            <span class="card-title">Pen & fit</span>
            <button class="btn btn-ghost btn-icon btn-sm" aria-label="Close" onClick={() => setSide(false)}><Icon name="x" /></button>
          </div>
          <div class="insp-sec">
            <div class="label">Pen</div>
            <RulerSlider label="Weight" value={props.doc.params.weight} min={8} max={240} step={1} def={DEFAULT_PARAMS.weight}
              onInput={(v) => setParam("weight", v, { transient: true })} onCommit={commit} />
            <RulerSlider label="Pressure" value={props.doc.params.pressure} min={0} max={1} step={0.01} def={DEFAULT_PARAMS.pressure}
              hint="How much Apple Pencil pressure changes the width" onInput={(v) => setParam("pressure", v, { transient: true })} onCommit={commit} />
            <RulerSlider label="Contrast" value={props.doc.params.contrast} min={0} max={1} step={0.01} def={0}
              onInput={(v) => setParam("contrast", v, { transient: true })} onCommit={commit} />
          </div>
          <div class="insp-sec">
            <div class="label">Fit to lines</div>
            <p class="help" style={{ margin: 0 }}>Scales letters so they sit on the baseline and reach the x-height, ascender or cap height. Their shape stays yours.</p>
            <div class="stack">
              <button class="btn btn-sm" onClick={() => fitGlyphs([char()])} disabled={!isHand(char())}>This letter</button>
              <button class="btn btn-sm" onClick={() => fitGlyphs("hand")}>All written letters</button>
            </div>
          </div>
          <div class="insp-sec">
            <div class="label">Input</div>
            <div class="insp-row">
              <span>{penOnly() ? "Pencil draws, fingers pan" : "Any touch draws"}</span>
              <button class="btn btn-sm" aria-pressed={penOnly()} onClick={() => setPenOnly(!penOnly())}>Pencil only</button>
            </div>
          </div>
          <div class="help">
            <p>Write between the blue lines: the baseline is where letters sit, x-height is the top of letters like “x”.</p>
            <p>The first stroke on a template letter replaces it. Every stroke becomes editable points in Glyphs.</p>
            <p><span class="kbd">←</span> <span class="kbd">→</span> walk through every character, set after set · accented letters are made from your base letters · <span class="kbd">⌘Z</span> undoes a stroke · hold <span class="kbd">⌘</span> and drag to resize.</p>
          </div>
        </aside>
      </div>

      <div class="strip">
        <div class="strip-row" role="group" aria-label="Letters" ref={strip}>
          <For each={chars()}>
            {(c) => (
              <button class="strip-cell" data-char={c} aria-current={char() === c} aria-label={`Write ${c}`} onClick={() => setSelectedChar(c)}>
                <Show when={props.doc.glyphs[c]} fallback={<span>{c}</span>}>
                  <GlyphSvg doc={props.doc} char={c} pad={40} />
                </Show>
                <Show when={isHand(c)}><span class="done" /></Show>
              </button>
            )}
          </For>
        </div>
      </div>
    </div>
  );
}
