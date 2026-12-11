import { WEIGHT_NAMES } from "./font-info";

export const DEFAULT_ITALIC_SLANT = 10;

export const FAMILY_WEIGHTS = Object.keys(WEIGHT_NAMES).map(Number);

/**
 * Stem thickness of each weight relative to Regular, close to what real families use (a Black stem is
 * about 1.7× the Regular one, not the 2.5× a straight scale of the pen would give).
 */
export const STEM_RATIOS: Record<number, number> = { 100: 0.4, 200: 0.55, 300: 0.75, 400: 1, 500: 1.12, 600: 1.25, 700: 1.42, 800: 1.58, 900: 1.72 };
