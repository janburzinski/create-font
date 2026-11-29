export const UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
export const LOWER = "abcdefghijklmnopqrstuvwxyz".split("");
export const DIGITS = "0123456789".split("");
export const PUNCT = ".,:;!?'\"-–()[]/\\&#%+=*_<>@$€".split("");
export const EXTRA = "ÄÖÜäöüß".split("");

export const CHARSET_GROUPS = [
  { id: "upper", label: "Uppercase", chars: UPPER },
  { id: "lower", label: "Lowercase", chars: LOWER },
  { id: "digits", label: "Figures", chars: DIGITS },
  { id: "punct", label: "Punctuation", chars: PUNCT },
  { id: "extra", label: "German", chars: EXTRA },
] as const;

export const CHARSET: string[] = CHARSET_GROUPS.flatMap((g) => [...g.chars]);

export const PANGRAMS = [
  "Handgloves",
  "Sphinx of black quartz, judge my vow.",
  "Zwölf Boxkämpfer jagen Viktor quer über den großen Sylter Deich.",
  "The quick brown fox jumps over the lazy dog 0123456789",
];
