import { DEFAULT_SOUNDS } from "../../constants/sound-defaults";
import { SOUND_CANDIDATES } from "../../constants/sounds";
import type { SoundConfig, SoundName, SoundSetup } from "../../types/sound";

/**
 * Plays the recorded interface sounds (public/sounds) through Web Audio. Loaded on demand by
 * sound.ts: the bytes are fetched when the browser is idle, decoded on the first touch, and a
 * sound that isn't ready yet is skipped rather than played late.
 */
const SETUP_KEY = "create:sound-setup";
const MIN_GAP: Partial<Record<SoundName, number>> = { tick: 0.03, snap: 0.09, stroke: 0.05 };

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const bytes = new Map<string, Promise<ArrayBuffer | null>>();
const decoding = new Map<string, Promise<AudioBuffer | null>>();
const ready = new Map<string, { buffer: AudioBuffer; onset: number }>();
const last: Partial<Record<SoundName, number>> = {};
const turn = new Map<string, number>();

function readOverrides(): Partial<SoundSetup> {
  try {
    const raw = JSON.parse(localStorage.getItem(SETUP_KEY) ?? "{}") as Partial<SoundSetup>;
    const out: Partial<SoundSetup> = {};
    for (const name of Object.keys(DEFAULT_SOUNDS) as SoundName[]) {
      const c = raw[name];
      const pick = c && SOUND_CANDIDATES.find((s) => s.event === name && s.id === c.id);
      if (!pick) continue;
      const { gain, rate, hp, lp, start, end, variation } = { ...DEFAULT_SOUNDS[name], ...c };
      const inRange = (v: unknown, lo: number, hi: number) => typeof v === "number" && v >= lo && v <= hi;
      if (!(inRange(gain, -60, 6) && inRange(rate, 0.25, 4) && inRange(hp, 0, 22050) && inRange(lp, 0, 22050) && inRange(start, 0, 2000) && inRange(end, 0, 5000) && inRange(variation, 0, 1))) continue;
      out[name] = { id: pick.id, n: pick.cuts.length, gain, rate, hp, lp, start, end, variation };
    }
    return out;
  } catch {
    return {};
  }
}

let overrides = readOverrides();
const listeners = new Set<() => void>();
window.addEventListener("storage", (e) => {
  if (e.key !== SETUP_KEY) return;
  overrides = readOverrides();
  for (const fn of listeners) fn();
});

export const urlsFor = (c: Pick<SoundConfig, "id" | "n">) => Array.from({ length: c.n }, (_, i) => `/sounds/${c.id}-${i + 1}.mp3`);
export const setupFor = (name: SoundName): SoundConfig => overrides[name] ?? DEFAULT_SOUNDS[name];
export const currentSetup = (): SoundSetup => ({ ...DEFAULT_SOUNDS, ...overrides });
export const isOverridden = (name: SoundName) => overrides[name] != null;

/** Calls `fn` whenever the device's choices change (here or in another tab). */
export function onSetupChange(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** Use `config` for `name` on this device from now on, or go back to the default with null. */
export function choose(name: SoundName, config: SoundConfig | null) {
  if (config) overrides[name] = { ...config };
  else delete overrides[name];
  try {
    if (Object.keys(overrides).length) localStorage.setItem(SETUP_KEY, JSON.stringify(overrides));
    else localStorage.removeItem(SETUP_KEY);
  } catch { /* storage blocked: it lasts for this visit */ }
  for (const fn of listeners) fn();
  if (ctx) for (const url of urlsFor(setupFor(name))) void decode(url);
}

function context(): AudioContext | null {
  if (!ctx) {
    // created before any gesture it would only warn and stay silent
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return null;
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    master = ctx.createGain();
    master.connect(ctx.destination);
  }
  // Safari starts contexts suspended until a gesture
  if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  return ctx;
}

function fetchBytes(url: string) {
  let p = bytes.get(url);
  if (!p) {
    p = fetch(url).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
    bytes.set(url, p);
  }
  return p;
}

/** Where the sound starts: MP3 decoders may pad the front with a little silence. */
function findOnset(buffer: AudioBuffer) {
  const data = buffer.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
  let i = 0;
  while (i < data.length && Math.abs(data[i]) < peak * 0.06) i++;
  return Math.max(0, i / buffer.sampleRate - 0.002);
}

function decode(url: string): Promise<AudioBuffer | null> {
  let p = decoding.get(url);
  if (!p) {
    const c = context();
    if (!c) return Promise.resolve(null);
    p = fetchBytes(url).then(async (data) => {
      if (!data) return null;
      try {
        // older Safari only has the callback form
        const buffer = await new Promise<AudioBuffer>((resolve, reject) => c.decodeAudioData(data.slice(0), resolve, reject));
        ready.set(url, { buffer, onset: findOnset(buffer) });
        return buffer;
      } catch {
        return null;
      }
    });
    decoding.set(url, p);
  }
  return p;
}

/** Download the current set without touching audio (no gesture needed). */
export function prefetch() {
  for (const c of Object.values(currentSetup())) for (const url of urlsFor(c)) void fetchBytes(url);
}

/** On a gesture: start audio and decode the current set. */
export function prime() {
  if (!context()) return;
  for (const c of Object.values(currentSetup())) for (const url of urlsFor(c)) void decode(url);
}

const db = (x: number) => Math.pow(10, x / 20);

function nextIndex(key: string, n: number) {
  if (n <= 1) return 0;
  const prev = turn.get(key) ?? -1;
  // never the same take twice in a row
  const i = prev < 0 ? Math.floor(Math.random() * n) : (prev + 1 + Math.floor(Math.random() * (n - 1))) % n;
  turn.set(key, i);
  return i;
}

function start(entry: { buffer: AudioBuffer; onset: number }, c: SoundConfig) {
  const ac = ctx!;
  const v = Math.max(0, Math.min(1, c.variation));
  const src = ac.createBufferSource();
  src.buffer = entry.buffer;
  const rate = Math.max(0.25, c.rate * (1 + (Math.random() * 2 - 1) * 0.06 * v));
  src.playbackRate.value = rate;
  let node: AudioNode = src;
  if (c.hp > 25) {
    const f = ac.createBiquadFilter();
    f.type = "highpass";
    f.frequency.value = c.hp;
    node = node.connect(f);
  }
  if (c.lp < 19000) {
    const f = ac.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = c.lp;
    node = node.connect(f);
  }
  const g = ac.createGain();
  const level = db(c.gain + (Math.random() * 2 - 1) * 2 * v);
  const t = ac.currentTime;
  const offset = Math.min(entry.onset + c.start / 1000, entry.buffer.duration - 0.005);
  g.gain.setValueAtTime(level, t);
  node.connect(g).connect(master!);
  if (c.end > 0) {
    const len = c.end / 1000;
    const fade = Math.min(0.015, len / 2);
    g.gain.setValueAtTime(level, t + (len - fade) / rate);
    g.gain.linearRampToValueAtTime(0, t + len / rate);
    src.start(t, offset, len + 0.005);
  } else src.start(t, offset);
}

/** The app's sounds: throttled when they'd pile up, and skipped if loading would make them late. */
export function play(name: SoundName) {
  const c = context();
  if (!c) return;
  const now = c.currentTime;
  if (last[name] != null && now - last[name]! < (MIN_GAP[name] ?? 0.015)) return;
  last[name] = now;
  const config = setupFor(name);
  const urls = urlsFor(config);
  const url = urls[nextIndex(name, urls.length)];
  const entry = ready.get(url);
  if (entry) return start(entry, config);
  for (const u of urls) void decode(u);
  void decode(url).then(() => {
    const late = ready.get(url);
    if (late && c.currentTime - now < 0.08) start(late, config);
  });
}

/** For the Sound lab: waits for the file, then plays it with `config`, unthrottled. */
export async function audition(config: SoundConfig, take?: number) {
  if (!context()) return false;
  const urls = urlsFor(config);
  const url = urls[take ?? nextIndex(config.id, urls.length)];
  await decode(url);
  const entry = ready.get(url);
  if (!entry) return false;
  start(entry, config);
  return true;
}

/** The audio context, for comparing against the old synthesised sounds. */
export function audioOut() {
  const c = context();
  return c && master ? { ctx: c, out: master as AudioNode } : null;
}