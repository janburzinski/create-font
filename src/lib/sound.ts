import { createSignal } from "solid-js";

/**
 * Small interface sounds, synthesised with Web Audio so nothing has to load.
 * They stay quiet and short; every one can be switched off at once.
 */
export type SoundName = "press" | "tab" | "tick" | "snap" | "toggleOn" | "toggleOff" | "success" | "error" | "stroke" | "undo";

const KEY = "create:sounds";
const [soundOn, setSoundSignal] = createSignal(typeof localStorage === "undefined" || localStorage.getItem(KEY) !== "off");
export { soundOn };

export function toggleSound() {
  const on = !soundOn();
  if (!on) play("toggleOff");
  setSoundSignal(on);
  localStorage.setItem(KEY, on ? "on" : "off");
  if (on) play("toggleOn");
}

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;

function audio(): AudioContext | null {
  if (!ctx) {
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    master = ctx.createGain();
    master.gain.value = 0.7;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.08), ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  // Safari starts contexts suspended until a gesture
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

function tone(freq: number, dur: number, gain: number, opts: { type?: OscillatorType; at?: number; to?: number } = {}) {
  const c = ctx!;
  const t = c.currentTime + (opts.at ?? 0);
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = opts.type ?? "sine";
  o.frequency.setValueAtTime(freq, t);
  if (opts.to) o.frequency.exponentialRampToValueAtTime(opts.to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master!);
  o.start(t);
  o.stop(t + dur + 0.03);
}

function noise(dur: number, gain: number, freq: number, q = 1.2) {
  const c = ctx!;
  const t = c.currentTime;
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  const f = c.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = freq;
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master!);
  src.start(t);
  src.stop(t + dur + 0.02);
}

const MIN_GAP: Partial<Record<SoundName, number>> = { tick: 0.03, snap: 0.09, stroke: 0.05 };
const last: Partial<Record<SoundName, number>> = {};

export function play(name: SoundName) {
  if (!soundOn()) return;
  const c = audio();
  if (!c) return;
  const now = c.currentTime;
  const gap = MIN_GAP[name] ?? 0.015;
  if (last[name] != null && now - last[name]! < gap) return;
  last[name] = now;
  switch (name) {
    case "press":
      noise(0.018, 0.09, 3200);
      tone(1100, 0.022, 0.012);
      break;
    case "tab":
      tone(720, 0.045, 0.028, { type: "triangle", to: 560 });
      break;
    case "tick":
      tone(2600, 0.012, 0.012);
      break;
    case "snap":
      tone(1320, 0.03, 0.022, { type: "triangle" });
      tone(1980, 0.045, 0.02, { type: "triangle", at: 0.028 });
      break;
    case "toggleOn":
      tone(660, 0.05, 0.026, { type: "triangle" });
      tone(990, 0.06, 0.024, { type: "triangle", at: 0.045 });
      break;
    case "toggleOff":
      tone(990, 0.05, 0.024, { type: "triangle" });
      tone(660, 0.06, 0.022, { type: "triangle", at: 0.045 });
      break;
    case "success":
      tone(1046.5, 0.14, 0.03, { type: "triangle" });
      tone(1318.5, 0.22, 0.028, { type: "triangle", at: 0.08 });
      break;
    case "error":
      tone(240, 0.2, 0.04, { type: "triangle", to: 170 });
      break;
    case "stroke":
      noise(0.03, 0.035, 1800, 0.8);
      break;
    case "undo":
      tone(540, 0.05, 0.024, { type: "triangle", to: 430 });
      break;
  }
}

/** Clicks and toggles for every button, wired once for the whole app. */
export function installInterfaceSounds() {
  const onClick = (e: MouseEvent) => {
    const el = (e.target as Element | null)?.closest<HTMLElement>("button, a.section, .card[role=link]");
    if (!el || (el as HTMLButtonElement).disabled) return;
    if (el.closest("[data-silent]")) return;
    // this runs before the app's handlers, so aria-pressed is still the old state
    const pressed = el.getAttribute("aria-pressed");
    if (el.matches("a.section") || el.closest(".seg")) {
      if (pressed !== "true" && el.getAttribute("aria-current") !== "page") play("tab");
      else play("press");
    } else if (pressed != null) play(pressed === "true" ? "toggleOff" : "toggleOn");
    else play("press");
  };
  window.addEventListener("click", onClick, true);
  return () => window.removeEventListener("click", onClick, true);
}
