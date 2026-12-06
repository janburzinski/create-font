import type { SoundCandidate, SoundName, SoundSource } from "../types/sound";

const fs = (id: number, author: string, title: string): SoundSource => ({
  title,
  author,
  url: `https://freesound.org/people/${encodeURIComponent(author)}/sounds/${id}/`,
  license: "CC0 1.0",
});
const kenney = (pack: string, title: string): SoundSource => ({ title, author: "Kenney", url: `https://kenney.nl/assets/${pack}`, license: "CC0 1.0" });
const cut = (file: string, at: number, dur: number) => ({ file, at, dur });
const FS = (id: number) => `freesound/${id}.mp3`;
const K = (path: string) => `kenney/${path}.ogg`;

export const SOUND_EVENTS: { name: SoundName; label: string; when: string; key: string }[] = [
  { name: "press", label: "Press", when: "Any button", key: "1" },
  { name: "tab", label: "Tab", when: "Switching sections and segmented options", key: "2" },
  { name: "toggleOn", label: "Toggle on", when: "A toggle button turning on", key: "3" },
  { name: "toggleOff", label: "Toggle off", when: "A toggle button turning off", key: "4" },
  { name: "tick", label: "Tick", when: "Slider passing a ruler mark", key: "5" },
  { name: "snap", label: "Snap", when: "Dragging onto a guide line", key: "6" },
  { name: "stroke", label: "Stroke", when: "Lifting the pen after drawing", key: "7" },
  { name: "undo", label: "Undo", when: "Undo and redo", key: "8" },
  { name: "success", label: "Success", when: "Export, saved version, fit to lines", key: "9" },
  { name: "error", label: "Error", when: "Error messages", key: "0" },
];

/** Every recording on offer, cut and cleaned by scripts/sounds/build.ts into public/sounds. */
export const SOUND_CANDIDATES: SoundCandidate[] = [
  // press: a soft mechanical click
  { id: "press-mouse", event: "press", label: "Mouse, soft", note: "The duller presses of one computer mouse.", source: fs(399443, "chestnutjam", "mouse clicks"),
    cuts: [cut(FS(399443), 3.276, 0.07), cut(FS(399443), 4.32, 0.07), cut(FS(399443), 5.421, 0.07)], process: { hp: 250, lp: 9000 } },
  { id: "press-mouse-bright", event: "press", label: "Mouse, bright", note: "The crisp presses of the same mouse.", source: fs(399443, "chestnutjam", "mouse clicks"),
    cuts: [cut(FS(399443), 0.189, 0.06), cut(FS(399443), 2.169, 0.06), cut(FS(399443), 8.712, 0.06)], process: { hp: 300, lp: 9000 } },
  { id: "press-florian", event: "press", label: "Mouse button", note: "A single computer mouse click, close up.", source: fs(683099, "florianreichelt", "computer mouse click"),
    cuts: [cut(FS(683099), 0.174, 0.055)], process: { hp: 200, lp: 9000 } },
  { id: "press-keyboard", event: "press", label: "Keyboard key", note: "One key pressed down on a keyboard.", source: fs(570754, "Foxfire-", "Keyboard - Press down"),
    cuts: [cut(FS(570754), 0.075, 0.09)], process: { hp: 200, lp: 9000 } },
  { id: "press-pen", event: "press", label: "Pen click", note: "A retractable pen, clicked twice.", source: fs(431492, "LexzachGames", "Pen Click"),
    cuts: [cut(FS(431492), 0.018, 0.07), cut(FS(431492), 0.225, 0.07)], process: { hp: 300, lp: 9000 } },
  { id: "press-kenney", event: "press", label: "UI click", note: "Short clicks from Kenney's UI Audio pack.", source: kenney("ui-audio", "UI Audio"),
    cuts: [cut(K("ui-audio/Audio/click1"), 0, 0.06), cut(K("ui-audio/Audio/click3"), 0.012, 0.06), cut(K("ui-audio/Audio/click5"), 0.003, 0.03)], process: { hp: 250, lp: 9000 } },

  // tab: a light tap
  { id: "tab-screen", event: "tab", label: "Finger on glass", note: "A fingertip knocking on a screen.", source: fs(368680, "LilMati", "Knocking On Screen, 01.wav"),
    cuts: [cut(FS(368680), 0.078, 0.06), cut(FS(368680), 0.468, 0.06)], process: { hp: 180, lp: 8000 } },
  { id: "tab-tick", event: "tab", label: "Button tick", note: "A small hardware button.", source: fs(268108, "NenadSimic", "Button Tick"),
    cuts: [cut(FS(268108), 0, 0.04)], process: { hp: 250, lp: 9000 } },
  { id: "tab-flick", event: "tab", label: "Switch flick", note: "Tiny switch flicks from Kenney's UI Audio pack.", source: kenney("ui-audio", "UI Audio"),
    cuts: [cut(K("ui-audio/Audio/switch13"), 0, 0.022), cut(K("ui-audio/Audio/switch14"), 0, 0.026)], process: { hp: 300, lp: 9000 } },
  { id: "tab-select", event: "tab", label: "Select", note: "Soft select taps from Kenney's Interface Sounds.", source: kenney("interface-sounds", "Interface Sounds"),
    cuts: [cut(K("interface-sounds/Audio/select_001"), 0, 0.04), cut(K("interface-sounds/Audio/select_002"), 0, 0.04)], process: { hp: 250, lp: 9000 } },

  // toggles: one switch, two sides
  { id: "on-light", event: "toggleOn", label: "Light switch", note: "A wall light switch flicked on.", source: fs(257958, "FillSoko", "Light Switch ON / OFF"),
    cuts: [cut(FS(257958), 4.104, 0.07), cut(FS(257958), 9.615, 0.07)], process: { hp: 250, lp: 10000 } },
  { id: "on-wall", event: "toggleOn", label: "Rocker switch", note: "A different wall switch, the brighter side.", source: fs(423512, "SomeoneCool15", "Light Switch Click On and Off"),
    cuts: [cut(FS(423512), 0.045, 0.08), cut(FS(423512), 1.956, 0.08), cut(FS(423512), 2.583, 0.08)], process: { hp: 200, lp: 9000 } },
  { id: "on-lamp", event: "toggleOn", label: "Lamp switch", note: "A bedside lamp's inline switch.", source: fs(548156, "simong1006", "Bedside Lamp Switch On/Off.wav"),
    cuts: [cut(FS(548156), 9.708, 0.055), cut(FS(548156), 10.869, 0.045)], process: { hp: 300, lp: 9000 } },
  { id: "off-light", event: "toggleOff", label: "Light switch", note: "The same light switch flicked off.", source: fs(257958, "FillSoko", "Light Switch ON / OFF"),
    cuts: [cut(FS(257958), 2.127, 0.08), cut(FS(257958), 7.158, 0.08)], process: { hp: 250, lp: 10000 } },
  { id: "off-wall", event: "toggleOff", label: "Rocker switch", note: "The wall switch, the duller side.", source: fs(423512, "SomeoneCool15", "Light Switch Click On and Off"),
    cuts: [cut(FS(423512), 0.621, 0.1), cut(FS(423512), 1.38, 0.1)], process: { hp: 200, lp: 9000 } },
  { id: "off-lamp", event: "toggleOff", label: "Lamp switch", note: "The lamp switch, the other way.", source: fs(548156, "simong1006", "Bedside Lamp Switch On/Off.wav"),
    cuts: [cut(FS(548156), 3.234, 0.08), cut(FS(548156), 6.861, 0.08)], process: { hp: 300, lp: 9000 } },

  // tick: a tiny detent
  { id: "tick-watch", event: "tick", label: "Watch", note: "A wristwatch's tick.", source: fs(117280, "Alexsani", "front tick.wav"),
    cuts: [cut(FS(117280), 0.204, 0.04), cut(FS(117280), 0.456, 0.036)], process: { hp: 400, lp: 10000 } },
  { id: "tick-stopwatch", event: "tick", label: "Stopwatch", note: "A mechanical stopwatch, dry.", source: fs(275802, "DavidJGurney", "Ticking Stopwatch (dry)"),
    cuts: [cut(FS(275802), 0, 0.035), cut(FS(275802), 0.48, 0.035), cut(FS(275802), 1.491, 0.035)], process: { hp: 500, lp: 8000 } },
  { id: "tick-kenney", event: "tick", label: "UI tick", note: "Ticks from Kenney's Interface Sounds.", source: kenney("interface-sounds", "Interface Sounds"),
    cuts: [cut(K("interface-sounds/Audio/tick_002"), 0, 0.02), cut(K("interface-sounds/Audio/tick_004"), 0.021, 0.035)], process: { hp: 400, lp: 10000 } },

  // snap: catching a guide
  { id: "snap-magnet", event: "snap", label: "Magnets", note: "Two small magnets clicking together.", source: fs(176918, "Eneasz", "magnets clicking together.wav"),
    cuts: [cut(FS(176918), 0.354, 0.07), cut(FS(176918), 1.782, 0.07), cut(FS(176918), 2.904, 0.07)], process: { hp: 400, lp: 8000 } },
  { id: "snap-chip", event: "snap", label: "Poker chip", note: "Clay chips set down and knocked together.", source: kenney("casino-audio", "Casino Audio"),
    cuts: [cut(K("casino-audio/Audio/chip-lay-1"), 0.039, 0.08), cut(K("casino-audio/Audio/chips-collide-1"), 0.072, 0.075)], process: { hp: 300, lp: 9000 } },
  { id: "snap-wood", event: "snap", label: "Wood tap", note: "Light knocks on wood.", source: kenney("impact-sounds", "Impact Sounds"),
    cuts: [cut(K("impact-sounds/Audio/impactWood_light_000"), 0, 0.07), cut(K("impact-sounds/Audio/impactWood_light_001"), 0, 0.07), cut(K("impact-sounds/Audio/impactWood_light_002"), 0, 0.07)], process: { hp: 150, lp: 8000 } },
  { id: "snap-latch", event: "snap", label: "Metal latch", note: "A small metal latch closing.", source: kenney("rpg-audio", "RPG Audio"),
    cuts: [cut(K("rpg-audio/Audio/metalLatch"), 0.021, 0.12)], process: { hp: 300, lp: 9000 } },

  // stroke: pencil on paper
  { id: "stroke-underline", event: "stroke", label: "Pencil underline", note: "A quick underlining stroke on paper.", source: fs(428338, "zembacraftworks", "Underlining Stroke on Paper"),
    cuts: [cut(FS(428338), 0.2, 0.28), cut(FS(428338), 1.394, 0.3)], process: { hp: 400, lp: 11000, denoise: true } },
  { id: "stroke-scribble", event: "stroke", label: "Scribble", note: "Short strokes from a scribble on paper.", source: fs(257518, "waldram", "Scribble_short.wav"),
    cuts: [cut(FS(257518), 1.026, 0.16), cut(FS(257518), 0.891, 0.13)], process: { hp: 400, lp: 11000, denoise: true } },
  { id: "stroke-pen", event: "stroke", label: "Pen scribble", note: "A ballpoint pen scribbling.", source: fs(211247, "Tomoyo Ichijouji", "Scribble"),
    cuts: [cut(FS(211247), 0.348, 0.16), cut(FS(211247), 0.735, 0.25)], process: { hp: 400, lp: 11000, denoise: true } },
  { id: "stroke-marker", event: "stroke", label: "Marker", note: "A felt marker drawing a circle.", source: fs(321137, "elliott.klein", "Sharpie marker drawing circle 01.wav"),
    cuts: [cut(FS(321137), 0, 0.35)], process: { hp: 300, lp: 11000, denoise: true } },

  // undo: a page going back
  { id: "undo-page", event: "undo", label: "Page flick", note: "A book page flicked.", source: kenney("rpg-audio", "RPG Audio"),
    cuts: [cut(K("rpg-audio/Audio/bookFlip3"), 0.027, 0.18), cut(K("rpg-audio/Audio/bookFlip2"), 0, 0.22)], process: { hp: 300, lp: 10000 } },
  { id: "undo-swipe", event: "undo", label: "Paper swipe", note: "A sheet of paper swiped across a desk.", source: fs(147285, "Frank1100", "fh_Paper_Swipe_Surface2_Short_01.wav"),
    cuts: [cut(FS(147285), 0, 0.3)], process: { hp: 300, lp: 10000 } },
  { id: "undo-turn", event: "undo", label: "Page turn", note: "A single page turned.", source: fs(397548, "LilMati", "Page Turn 01"),
    cuts: [cut(FS(397548), 0.033, 0.3)], process: { hp: 300, lp: 10000 } },

  // success: a small bell
  { id: "success-bell", event: "success", label: "Small bell", note: "A small bell, struck once and left to ring.", source: fs(96132, "BMacZero", "Bing1.wav"),
    cuts: [cut(FS(96132), 0.021, 0.55)], process: { hp: 300, lp: 9000, tail: 0.4 } },
  { id: "success-ding", event: "success", label: "Ding", note: "A clear single ding.", source: fs(394795, "LanooskiProductions", "Ding.wav"),
    cuts: [cut(FS(394795), 0.048, 0.55)], process: { hp: 300, lp: 9000, tail: 0.4 } },
  { id: "success-glass", event: "success", label: "Glass clink", note: "A light knock on a glass.", source: kenney("impact-sounds", "Impact Sounds"),
    cuts: [cut(K("impact-sounds/Audio/impactGlass_light_000"), 0, 0.2), cut(K("impact-sounds/Audio/impactGlass_light_002"), 0, 0.2)], process: { hp: 300, lp: 10000 } },
  { id: "success-tap", event: "success", label: "Glass tap", note: "A fingernail tapping a glass.", source: fs(427389, "zembacraftworks", "Glass Tap"),
    cuts: [cut(FS(427389), 0.078, 0.25)], process: { hp: 400, lp: 9000 } },

  // error: a muted knock
  { id: "error-thud", event: "error", label: "Thud", note: "A short, muffled thud.", source: fs(215162, "OtisJames", "thud.wav"),
    cuts: [cut(FS(215162), 0, 0.15)], process: { hp: 90, lp: 4000 } },
  { id: "error-knock", event: "error", label: "Double knock", note: "Two knocks on wood: no, no.", source: fs(66397, "110110010", "wood_knock.wav"),
    cuts: [cut(FS(66397), 0.012, 0.34)], process: { hp: 120, lp: 5000, tail: 0.08 } },
  { id: "error-soft", event: "error", label: "Soft impact", note: "Something soft dropped on a surface.", source: kenney("impact-sounds", "Impact Sounds"),
    cuts: [cut(K("impact-sounds/Audio/impactSoft_medium_000"), 0, 0.1), cut(K("impact-sounds/Audio/impactSoft_medium_002"), 0, 0.1)], process: { hp: 60, lp: 4000 } },
  { id: "error-knuckle", event: "error", label: "Knuckle knock", note: "One knuckle knock.", source: fs(63535, "florian_reinke", "knock1.wav"),
    cuts: [cut(FS(63535), 0.003, 0.16)], process: { hp: 120, lp: 5000 } },
];