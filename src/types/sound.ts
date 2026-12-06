export type SoundName = "press" | "tab" | "tick" | "snap" | "toggleOn" | "toggleOff" | "success" | "error" | "stroke" | "undo";

/** How one event plays: which recording, and the live shaping on top of it. */
export interface SoundConfig {
  /** Candidate id; its files are /sounds/<id>-1.mp3 … <id>-<n>.mp3. */
  id: string;
  n: number;
  /** Level in dB. */
  gain: number;
  /** Playback rate: 1 is as recorded, lower is deeper and slower. */
  rate: number;
  /** High-pass and low-pass corners in Hz. */
  hp: number;
  lp: number;
  /** Milliseconds cut from the start, and the longest it may ring (0 = all of it). */
  start: number;
  end: number;
  /** 0–1: how much each play drifts in pitch (up to ±6%) and level (up to ±2 dB). */
  variation: number;
}

export type SoundSetup = Record<SoundName, SoundConfig>;

/** One recording a candidate is cut from. */
export interface SoundSource {
  title: string;
  author: string;
  url: string;
  license: "CC0 1.0";
}

/** A processed cut of a source: seconds into the raw file. */
export interface SoundCut {
  file: string;
  at: number;
  dur: number;
}

export interface SoundCandidate {
  id: string;
  event: SoundName;
  label: string;
  /** What it physically is. */
  note: string;
  source: SoundSource;
  cuts: SoundCut[];
  /** Offline processing, applied by scripts/sounds/build.ts. */
  process: { hp?: number; lp?: number; denoise?: boolean; tail?: number };
  /** Live settings when it's picked. */
  live?: Partial<Omit<SoundConfig, "id" | "n">>;
}