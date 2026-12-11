import { For, Show, createSignal, createUniqueId, onCleanup, onMount, type JSX } from "solid-js";
import { SOUND_CANDIDATES, SOUND_EVENTS } from "../constants/sounds";
import { DEFAULT_SOUNDS } from "../constants/sound-defaults";
import type { SoundCandidate, SoundConfig, SoundName } from "../types/sound";
import { audioOut, audition, choose, currentSetup, isOverridden, onSetupChange, setupFor } from "../lib/sound/sound-engine";
import { playSynth } from "../lib/sound/sound-synth";
import { play, soundOn, toggleSound } from "../lib/sound/sound";
import { toast } from "../lib/app/toasts";
import { Segmented } from "../components/ui/Segmented";
import { RulerSlider } from "../components/ui/RulerSlider";
import { Icon } from "../components/ui/Icon";
import "../styles/sound-lab.css";

const CC0 = "https://creativecommons.org/publicdomain/zero/1.0/";

const REFERENCES = [
  { title: "Designing Sound", by: "Apple, WWDC17 (video)", url: "https://developer.apple.com/videos/play/wwdc2017/803/" },
  { title: "What Was That Noise: Mastering Creative UI Sound Design with Intention", by: "GDC (video)", url: "https://www.youtube.com/watch?v=13jP9am-MK8" },
  { title: "Applying sound to UI", by: "Material Design", url: "https://m2.material.io/design/sound/applying-sound-to-ui.html" },
  { title: "Sound & Touch: Design Beyond the Screen", by: "Google Design", url: "https://design.google/library/ux-sound-haptic-material-design" },
  { title: "Playing audio", by: "Apple Human Interface Guidelines", url: "https://developer.apple.com/design/human-interface-guidelines/playing-audio" },
  { title: "UI Sound Design: Henry Daw, on the small sounds that make a big difference", by: "A Sound Effect", url: "https://www.asoundeffect.com/ui-sound-design-henry-daw-small-sounds-make-big-difference/" },
  { title: "use-sound: a React hook for sound effects", by: "Josh W. Comeau", url: "https://www.joshwcomeau.com/react/announcing-use-sound-react-hook/" },
  { title: "Designing with Sound (book)", by: "Amber Case and Aaron Day", url: "https://caseorganic.com/books/designing-with-sound/" },
];

const same = (a: SoundConfig, b: SoundConfig) => (Object.keys(a) as (keyof SoundConfig)[]).every((k) => a[k] === b[k]);
const forEvent = (name: SoundName) => SOUND_CANDIDATES.filter((c) => c.event === name);

function PlayGlyph() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z" fill="currentColor" stroke="none" /></svg>;
}

function synth(name: SoundName) {
  const out = audioOut();
  if (out) playSynth(name, out.ctx, out.out);
}

/** A labelled range with its value; log scales for the filters. */
function Control(props: {
  label: string; value: number; min: number; max: number; step?: number; log?: boolean;
  format: (v: number) => string; onInput: (v: number) => void; onCommit: () => void;
}) {
  const id = createUniqueId();
  const toPos = (v: number) => (props.log ? (Math.log(v / props.min) / Math.log(props.max / props.min)) * 1000 : v);
  const fromPos = (p: number) => (props.log ? Math.round(props.min * Math.pow(props.max / props.min, p / 1000)) : p);
  return (
    <div class="lab-control">
      <label for={id}>{props.label}</label>
      <output for={id} class="mono">{props.format(props.value)}</output>
      <input
        id={id}
        type="range"
        min={props.log ? 0 : props.min}
        max={props.log ? 1000 : props.max}
        step={props.log ? 1 : props.step ?? 1}
        value={toPos(props.value)}
        aria-valuetext={props.format(props.value)}
        onInput={(e) => props.onInput(fromPos(Number(e.currentTarget.value)))}
        onChange={() => props.onCommit()}
      />
    </div>
  );
}

function EventPanel(props: { event: (typeof SOUND_EVENTS)[number]; version: () => number; draft: () => SoundConfig; setDraft: (c: SoundConfig) => void }) {
  const name = props.event.name;
  const current = () => (props.version(), setupFor(name));
  const overridden = () => (props.version(), isOverridden(name));
  const changed = () => !same(props.draft(), current());
  const update = (patch: Partial<SoundConfig>) => props.setDraft({ ...props.draft(), ...patch });
  const preview = () => void audition(props.draft());
  const pick = (c: SoundCandidate) => {
    update({ id: c.id, n: c.cuts.length });
    preview();
  };
  const headId = `lab-${name}`;
  return (
    <article class="panel lab-event" aria-labelledby={headId}>
      <header class="lab-event-head">
        <div>
          <h3 id={headId}>{props.event.label} <span class="kbd" title={`Press ${props.event.key} to play, Shift+${props.event.key} for the old sound`}>{props.event.key}</span></h3>
          <p>{props.event.when}</p>
        </div>
        <div class="lab-row">
          <button class="btn btn-sm" data-silent onClick={preview}><PlayGlyph /> Play</button>
          <button class="btn btn-sm btn-ghost" data-silent onClick={() => synth(name)} title="The synthesised sound it replaces">Old sound</button>
        </div>
      </header>

      <div class="lab-cands" role="radiogroup" aria-label={`Recordings for ${props.event.label}`}>
        <For each={forEvent(name)}>
          {(c) => (
            <div class="lab-cand" data-picked={props.draft().id === c.id}>
              <button class="btn btn-icon btn-sm btn-ghost" data-silent aria-label={`Play ${c.label}`} onClick={() => void audition({ ...props.draft(), id: c.id, n: c.cuts.length })}><PlayGlyph /></button>
              <label class="lab-cand-main">
                <input type="radio" name={`lab-${name}`} checked={props.draft().id === c.id} onChange={() => pick(c)} />
                <span class="lab-cand-text">
                  <span class="lab-cand-title">
                    {c.label}
                    <Show when={current().id === c.id}><span class="lab-badge">In use</span></Show>
                    <Show when={DEFAULT_SOUNDS[name].id === c.id}><span class="lab-badge lab-badge-quiet">Default</span></Show>
                  </span>
                  <span class="lab-cand-note">{c.note}{c.cuts.length > 1 ? ` ${c.cuts.length} takes.` : ""}</span>
                </span>
              </label>
              <span class="lab-cand-src">
                <a href={c.source.url} target="_blank" rel="noopener noreferrer" title={c.source.title}>{c.source.author}</a>
                <a href={CC0} target="_blank" rel="noopener noreferrer" title="Creative Commons Zero: no rights reserved">CC0</a>
              </span>
            </div>
          )}
        </For>
      </div>

      <div class="lab-controls">
        <Control label="Pitch" value={props.draft().rate} min={0.5} max={1.6} step={0.01} format={(v) => `${v.toFixed(2)}×`} onInput={(rate) => update({ rate })} onCommit={preview} />
        <Control label="Level" value={props.draft().gain} min={-48} max={0} format={(v) => `${v} dB`} onInput={(gain) => update({ gain })} onCommit={preview} />
        <Control label="High-pass" value={props.draft().hp} min={20} max={3000} log format={(v) => (v <= 20 ? "Off" : `${v} Hz`)} onInput={(hp) => update({ hp })} onCommit={preview} />
        <Control label="Low-pass" value={props.draft().lp} min={800} max={20000} log format={(v) => (v >= 19000 ? "Off" : `${(v / 1000).toFixed(1)} kHz`)} onInput={(lp) => update({ lp: lp >= 19000 ? 20000 : lp })} onCommit={preview} />
        <Control label="Start trim" value={props.draft().start} min={0} max={60} format={(v) => `${v} ms`} onInput={(start) => update({ start })} onCommit={preview} />
        <Control label="Length" value={props.draft().end} min={0} max={800} step={10} format={(v) => (v ? `${v} ms` : "Full")} onInput={(end) => update({ end })} onCommit={preview} />
        <Control label="Variation" value={Math.round(props.draft().variation * 100)} min={0} max={100} format={(v) => `${v}%`} onInput={(v) => update({ variation: v / 100 })} onCommit={preview} />
      </div>

      <footer class="lab-event-foot">
        <span class="lab-status" aria-live="polite">
          {changed() ? "Not in use yet" : overridden() ? "In use on this device" : "In use (default)"}
        </span>
        <div class="lab-row">
          <button class="btn btn-sm btn-ghost" disabled={!overridden() && !changed()} onClick={() => { choose(name, null); props.setDraft({ ...DEFAULT_SOUNDS[name] }); }}>
            <Icon name="reset" /> Default
          </button>
          <button class="btn btn-sm btn-primary" disabled={!changed()} onClick={() => choose(name, props.draft())}>
            <Icon name="check" /> Use this
          </button>
        </div>
      </footer>
    </article>
  );
}

/** A small pad with two guides: crossing one snaps, lifting the pen plays the stroke. */
function DrawPad() {
  let svg!: SVGSVGElement;
  const [strokes, setStrokes] = createSignal<string[]>([]);
  const [live, setLive] = createSignal("");
  const [hot, setHot] = createSignal<number | null>(null);
  const GUIDES = [0.3, 0.72];
  let points: [number, number][] = [];
  let drawing = false;
  const at = (e: PointerEvent): [number, number] => {
    const r = svg.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const path = (pts: [number, number][]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  const near = (y: number) => {
    const h = svg.getBoundingClientRect().height;
    const i = GUIDES.findIndex((g) => Math.abs(g * h - y) < 5);
    return i < 0 ? null : i;
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    svg.setPointerCapture(e.pointerId);
    drawing = true;
    points = [at(e)];
    setLive(path(points));
  };
  const move = (e: PointerEvent) => {
    if (!drawing) return;
    const p = at(e);
    points.push(p);
    setLive(path(points));
    const g = near(p[1]);
    if (g != null && g !== hot()) play("snap");
    setHot(g);
  };
  const up = () => {
    if (!drawing) return;
    drawing = false;
    setHot(null);
    if (points.length > 2) {
      setStrokes([...strokes(), path(points)]);
      play("stroke");
    }
    setLive("");
  };
  return (
    <div class="lab-pad-wrap">
      <svg ref={svg} class="lab-pad" role="img" aria-label="Drawing pad: draw with the mouse, a finger or a pen" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <For each={GUIDES}>{(g, i) => <line x1="0" x2="100%" y1={`${g * 100}%`} y2={`${g * 100}%`} classList={{ "lab-guide": true, hot: hot() === i() }} />}</For>
        <For each={strokes()}>{(d) => <path d={d} class="lab-ink" />}</For>
        <path d={live()} class="lab-ink" />
      </svg>
      <Show when={!strokes().length && !live()}><span class="lab-pad-hint" aria-hidden="true">Draw here. Crossing a line snaps; lifting the pen plays the stroke.</span></Show>
      <div class="lab-row">
        <button class="btn btn-sm" data-silent disabled={!strokes().length} onClick={() => { setStrokes(strokes().slice(0, -1)); play("undo"); }}><Icon name="undo" /> Undo</button>
        <button class="btn btn-sm btn-ghost" disabled={!strokes().length} onClick={() => setStrokes([])}>Clear</button>
      </div>
    </div>
  );
}

function TryIt() {
  const [view, setView] = createSignal<"design" | "glyphs" | "write">("design");
  const [grid, setGrid] = createSignal(true);
  const [weight, setWeight] = createSignal(84);
  return (
    <div class="panel lab-try">
      <div class="lab-row lab-wrap">
        <button class="btn btn-sm btn-primary">Primary</button>
        <button class="btn btn-sm">Button</button>
        <Segmented label="View" value={view()} onChange={setView} options={[{ value: "design", label: "Design" }, { value: "glyphs", label: "Glyphs" }, { value: "write", label: "Write" }]} />
        <button class="btn btn-sm" aria-pressed={grid()} onClick={() => setGrid(!grid())}><Icon name="grid" /> Grid</button>
        <button class="btn btn-sm" data-silent onClick={() => { play("success"); toast("Saved version “Sound lab” (not really)"); }}>Success</button>
        <button class="btn btn-sm" data-silent onClick={() => toast("Couldn't save. This one is only a test.", "error")}>Error</button>
      </div>
      <RulerSlider label="Weight" value={weight()} min={20} max={200} step={1} onInput={setWeight} />
      <DrawPad />
    </div>
  );
}

function FindMore() {
  const [q, setQ] = createSignal("pencil paper");
  const enc = () => encodeURIComponent(q().trim());
  const links = () => [
    { label: "Freesound (CC0)", url: `https://freesound.org/search/?q=${enc()}&f=license:%22Creative+Commons+0%22` },
    { label: "YouTube", url: `https://www.youtube.com/results?search_query=${enc()}` },
    { label: "Kenney", url: `https://kenney.nl/assets?search=${enc()}` },
  ];
  return (
    <>
      <form class="lab-row lab-wrap" role="search" onSubmit={(e) => { e.preventDefault(); window.open(links()[0].url, "_blank", "noopener"); }}>
        <label class="sr-only" for="lab-q">Sound to look for</label>
        <input id="lab-q" class="input lab-q" value={q()} onInput={(e) => setQ(e.currentTarget.value)} placeholder="e.g. pencil paper, switch, small bell" />
        <For each={links()}>{(l) => <a class="btn btn-sm" href={l.url} target="_blank" rel="noopener noreferrer">{l.label}</a>}</For>
      </form>
      <ul class="lab-refs">
        <For each={REFERENCES}>
          {(r) => <li><a href={r.url} target="_blank" rel="noopener noreferrer">{r.title}</a> <span>{r.by}</span></li>}
        </For>
      </ul>
    </>
  );
}

/** Audition, shape and pick the recordings behind the interface sounds. */
export function SoundLab() {
  const [version, setVersion] = createSignal(0);
  const drafts = new Map<SoundName, [() => SoundConfig, (c: SoundConfig) => void]>();
  for (const e of SOUND_EVENTS) drafts.set(e.name, createSignal<SoundConfig>({ ...setupFor(e.name) }));
  const bump = () => setVersion(version() + 1);
  onCleanup(onSetupChange(bump));

  onMount(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement;
      if (t.matches("input:not([type=range]):not([type=radio]), textarea, [contenteditable]")) return;
      const ev = SOUND_EVENTS.find((x) => e.code === `Digit${x.key}`);
      if (!ev) return;
      e.preventDefault();
      if (e.shiftKey) synth(ev.name);
      else void audition(drafts.get(ev.name)![0]());
    };
    window.addEventListener("keydown", onKey);
    onCleanup(() => window.removeEventListener("keydown", onKey));
  });

  const copyConfig = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(currentSetup(), null, 2));
      toast("Copied the sound setup");
    } catch {
      toast("Couldn't copy. Open “Setup as JSON” and select it instead.", "error");
    }
  };
  const resetAll = () => {
    for (const e of SOUND_EVENTS) {
      choose(e.name, null);
      drafts.get(e.name)![1]({ ...DEFAULT_SOUNDS[e.name] });
    }
  };
  const anyOverride = () => (version(), SOUND_EVENTS.some((e) => isOverridden(e.name)));

  const section = (id: string, title: string, children: JSX.Element, help?: string) => (
    <section class="lab-section" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {help && <p class="lab-help">{help}</p>}
      {children}
    </section>
  );

  return (
    <div class="library">
      <div class="lab-inner">
        <div class="lib-hero">
          <div>
            <h1>Sound lab</h1>
            <p>Every interface sound in create is a short cut of a real recording. Listen to the candidates, shape them, and pick what this device plays. Keys 1 to 0 play each sound; Shift plays the old synthesised one.</p>
          </div>
          <div class="lab-row">
            <button class="btn btn-sm" onClick={copyConfig}><Icon name="copy" /> Copy config</button>
            <button class="btn btn-sm btn-ghost" disabled={!anyOverride()} onClick={resetAll}><Icon name="reset" /> Reset all</button>
          </div>
        </div>

        <Show when={!soundOn()}>
          <div class="panel lab-note">
            <span>Interface sounds are off, so the app stays quiet. The lab still plays when you ask it to.</span>
            <button class="btn btn-sm" data-silent onClick={toggleSound}>Turn sounds on</button>
          </div>
        </Show>

        {section("lab-try", "Try it", <TryIt />, "Real controls, playing whatever each sound is set to now.")}

        {section("lab-sounds", "Sounds", (
          <div class="lab-events">
            <For each={SOUND_EVENTS}>
              {(e) => <EventPanel event={e} version={version} draft={drafts.get(e.name)![0]} setDraft={drafts.get(e.name)![1]} />}
            </For>
          </div>
        ), "“Use this” keeps a choice on this device right away. Copy config and send it over to make it the default for everyone.")}

        <details class="lab-json">
          <summary>Setup as JSON</summary>
          <pre class="mono" tabIndex={0}>{(version(), JSON.stringify(currentSetup(), null, 2))}</pre>
        </details>

        {section("lab-find", "Find more", <FindMore />, "Search for more recordings (Freesound filtered to CC0) or reference videos. Check each file's licence before using it.")}
      </div>
    </div>
  );
}