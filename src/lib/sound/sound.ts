import { createSignal } from "solid-js";
import type { SoundName } from "../../types/sound";

export type { SoundName };

/**
 * Small interface sounds, cut from real recordings (see docs/sound-credits.md). The player and its
 * files load on their own, after the page: this module only decides when to play. Every sound can
 * be switched off at once, and #/sounds is the lab for auditioning and tuning them.
 */
const KEY = "create:sounds";
const [soundOn, setSoundSignal] = createSignal(typeof localStorage === "undefined" || localStorage.getItem(KEY) !== "off");
export { soundOn };

type Engine = typeof import("./sound-engine");
let engine: Engine | null = null;
let loading: Promise<Engine> | null = null;

/** The player, loaded once. */
export function loadSoundEngine() {
  loading ??= import("./sound-engine").then((m) => (engine = m));
  return loading;
}

export function toggleSound() {
  const on = !soundOn();
  if (!on) play("toggleOff");
  setSoundSignal(on);
  localStorage.setItem(KEY, on ? "on" : "off");
  if (on) play("toggleOn");
}

export function play(name: SoundName) {
  if (!soundOn()) return;
  if (engine) engine.play(name);
  // the first sound loads the player; it still plays if that takes no longer than a blink
  else void loadSoundEngine().then((m) => { m.prime(); m.play(name); }).catch(() => {});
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
  // Audio may only start on a gesture: the first touch or key decodes the set, before its click lands.
  const onGesture = () => {
    if (!soundOn()) return;
    window.removeEventListener("pointerdown", onGesture, true);
    window.removeEventListener("keydown", onGesture, true);
    void loadSoundEngine().then((m) => m.prime()).catch(() => {});
  };
  // Meanwhile the files download once the page is idle, off the critical path.
  const idle = window.requestIdleCallback ?? ((fn: () => void) => setTimeout(fn, 2500));
  const handle = idle(() => {
    if (soundOn()) void loadSoundEngine().then((m) => m.prefetch()).catch(() => {});
  }, { timeout: 6000 });
  window.addEventListener("click", onClick, true);
  window.addEventListener("pointerdown", onGesture, true);
  window.addEventListener("keydown", onGesture, true);
  return () => {
    window.removeEventListener("click", onClick, true);
    window.removeEventListener("pointerdown", onGesture, true);
    window.removeEventListener("keydown", onGesture, true);
    (window.cancelIdleCallback ?? clearTimeout)(handle as number);
  };
}