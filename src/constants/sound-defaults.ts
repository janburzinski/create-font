import type { SoundSetup } from "../types/sound";

/**
 * What ships: the Sound lab (#/sounds) can override any of these on one device.
 * Levels are set from each recording's K-weighted loudness over its first 100 ms, relative to a press:
 * tab -3, toggles 0/-1, tick -9, snap -4, stroke -8, undo -3, success and error +1.
 */
export const DEFAULT_SOUNDS: SoundSetup = {
  press: { id: "press-mouse", n: 3, gain: -29, rate: 0.96, hp: 20, lp: 20000, start: 0, end: 0, variation: 0.6 },
  tab: { id: "tab-tick", n: 1, gain: -36, rate: 1.06, hp: 20, lp: 20000, start: 0, end: 0, variation: 0.6 },
  toggleOn: { id: "on-light", n: 2, gain: -31, rate: 1.04, hp: 20, lp: 20000, start: 0, end: 0, variation: 0.5 },
  toggleOff: { id: "off-light", n: 2, gain: -31, rate: 0.95, hp: 20, lp: 20000, start: 0, end: 0, variation: 0.5 },
  tick: { id: "tick-stopwatch", n: 3, gain: -41, rate: 1, hp: 20, lp: 20000, start: 0, end: 0, variation: 0.6 },
  snap: { id: "snap-wood", n: 3, gain: -29, rate: 1.12, hp: 20, lp: 20000, start: 0, end: 0, variation: 0.5 },
  stroke: { id: "stroke-underline", n: 2, gain: -41, rate: 1, hp: 20, lp: 20000, start: 0, end: 0, variation: 0.8 },
  undo: { id: "undo-page", n: 2, gain: -32, rate: 1, hp: 20, lp: 8000, start: 0, end: 0, variation: 0.6 },
  success: { id: "success-ding", n: 1, gain: -34, rate: 1, hp: 20, lp: 20000, start: 0, end: 0, variation: 0.3 },
  error: { id: "error-knuckle", n: 1, gain: -29, rate: 0.94, hp: 20, lp: 20000, start: 0, end: 0, variation: 0.4 },
};