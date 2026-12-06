import type { SoundSetup } from "../types/sound";

/** What ships: the Sound lab (#/sounds) can override any of these on one device. */
export const DEFAULT_SOUNDS: SoundSetup = {
  press: { id: "press-mouse", n: 3, gain: -29, rate: 0.96, hp: 20, lp: 20000, start: 0, end: 0, variation: 0.6 },
  tab: { id: "tab-screen", n: 2, gain: -29, rate: 1.05, hp: 20, lp: 20000, start: 0, end: 0, variation: 0.6 },
  toggleOn: { id: "on-light", n: 2, gain: -27, rate: 1.04, hp: 20, lp: 20000, start: 0, end: 0, variation: 0.5 },
  toggleOff: { id: "off-light", n: 2, gain: -28, rate: 0.95, hp: 20, lp: 20000, start: 0, end: 0, variation: 0.5 },
  tick: { id: "tick-watch", n: 2, gain: -36, rate: 1, hp: 20, lp: 20000, start: 0, end: 0, variation: 0.8 },
  snap: { id: "snap-magnet", n: 3, gain: -30, rate: 1, hp: 20, lp: 20000, start: 0, end: 0, variation: 0.6 },
  stroke: { id: "stroke-underline", n: 2, gain: -36, rate: 1, hp: 20, lp: 20000, start: 0, end: 0, variation: 0.8 },
  undo: { id: "undo-page", n: 2, gain: -26, rate: 1, hp: 20, lp: 20000, start: 0, end: 0, variation: 0.6 },
  success: { id: "success-bell", n: 1, gain: -27, rate: 1, hp: 20, lp: 20000, start: 0, end: 0, variation: 0.3 },
  error: { id: "error-thud", n: 1, gain: -23, rate: 0.92, hp: 20, lp: 20000, start: 0, end: 0, variation: 0.4 },
};