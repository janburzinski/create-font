
export const WEIGHT_NAMES: Record<number, string> = {
  100: "Thin", 200: "ExtraLight", 300: "Light", 400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold", 800: "ExtraBold", 900: "Black",
};

export const EMBEDDING = { installable: 0, restricted: 2, preview: 4, editable: 8 } as const;

/** Licenses offered in Font info; the URL goes into the font with the text. */
export const LICENSES = {
  ofl: { label: "SIL Open Font License 1.1", text: "This Font Software is licensed under the SIL Open Font License, Version 1.1. This license is available with a FAQ at: https://openfontlicense.org", url: "https://openfontlicense.org" },
  cc0: { label: "CC0 (public domain)", text: "To the extent possible under law, the author has waived all copyright and related rights to this font (CC0 1.0).", url: "https://creativecommons.org/publicdomain/zero/1.0/" },
} as const;
