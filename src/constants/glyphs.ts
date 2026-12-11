
export const MISSING_ADVANCE = 420;

export const BOWL_MIN = 0.2;

export const BOWL_MAX = 1;

/** How far a fitted curve may stray from the compiled outline, in font units (before rounding to whole units). */
export const FIT_TOLERANCE = 0.4;

/** Separates the two groups in a pair key of the exported table. */
export const PAIR_SEP = "\u0000";

/** Limits, so no input can stall the editor: length, commands, and how far any point may sit from the origin. */
export const PATH_LIMITS = { chars: 20_000, commands: 2_000, coordinate: 4_000 };
