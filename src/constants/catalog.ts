/** What the design system's foundation pages list. Values live in styles/base.css. */

export const COLOR_GROUPS = [
  { title: "Surfaces", note: "From the window edge inward: the chrome around everything, the page, sunken wells, then raised panels.", tokens: [["chrome", "Chrome"], ["bg", "Page"], ["bg-sunk", "Sunken"], ["panel", "Panel"], ["panel-2", "Panel 2"], ["panel-3", "Panel 3"]] },
  { title: "Lines", note: "1px borders. Strong lines outline controls; hover and pressed lines are a step stronger.", tokens: [["line", "Line"], ["line-strong", "Strong"], ["btn-hover-line", "Hover"], ["pressed-line", "Pressed"]] },
  { title: "Text", note: "Primary for content, secondary for descriptions, tertiary for labels and hints.", tokens: [["text", "Primary"], ["text-2", "Secondary"], ["text-3", "Tertiary"]] },
  { title: "Accent and status", note: "Accent marks focus and selection. Green and red are for success and problems only.", tokens: [["accent", "Accent"], ["accent-soft", "Accent soft"], ["ok", "Success"], ["danger", "Danger"], ["danger-line", "Danger line"]] },
  { title: "Editor", note: "Colours that only appear on the canvases: points, rulers, snapping.", tokens: [["ink", "Ink"], ["ink-soft", "Ink soft"], ["score", "Score"], ["snap", "Snap"], ["hatch", "Hatch"]] },
  { title: "Primary button", note: "Inverted: near-white in the dark theme, near-black in the light one.", tokens: [["primary", "Fill"], ["primary-fg", "Label"], ["primary-hover", "Hover"], ["primary-active", "Pressed"]] },
] as const;

export const TYPE_SCALE = [
  { name: "Page title", sample: "Your fonts", size: 22, weight: 500, tracking: "-0.015em", use: "Library and Agents headings" },
  { name: "Dialog title", sample: "Export a web font", size: 16, weight: 500, use: "Dialogs" },
  { name: "Body", sample: "Draw a letter once and every weight follows.", size: 14, weight: 400, use: "Paragraphs, lists" },
  { name: "Control", sample: "Export .otf", size: 13, weight: 500, use: "Buttons, inputs, menus" },
  { name: "Small control", sample: "Use template", size: 12.5, weight: 500, use: "Small buttons, segments, help text" },
  { name: "Label", sample: "Pen width here", size: 12, weight: 500, muted: true, use: "Field and group labels" },
  { name: "Value", sample: "1.00× · 500 · U+0048", size: 12, weight: 400, mono: true, use: "Numbers, code points" },
  { name: "Key", sample: "⌘ ⇧ Z", size: 11, weight: 400, mono: true, use: "Keyboard shortcuts" },
] as const;

export const RADII = [
  { px: 4, use: "Key, chip" },
  { px: 6, use: "Small button, segment" },
  { px: 7, use: "Button, input" },
  { px: 8, use: "Panel, segmented control", token: "--r" },
  { px: 9, use: "Menu, toast" },
  { px: 10, use: "Popover, card", token: "--r-lg" },
  { px: 12, use: "Dialog" },
  { px: 999, use: "Section dock, status chip" },
] as const;

export const SHADOWS = [
  { token: "hi", name: "Highlight", use: "The lit top edge of raised controls" },
  { token: "shadow-pop", name: "Pop", use: "Menus, popovers, the section dock" },
  { token: "shadow-toast", name: "Toast", use: "Toasts" },
  { token: "shadow-sheet", name: "Sheet", use: "Dialogs" },
  { token: "shadow-side", name: "Side", use: "Panels docked at the right edge" },
] as const;

export const MOTION = [
  { name: "Ease", value: "cubic-bezier(0.2, 0, 0, 1)", token: "--ease", use: "Everything that moves" },
  { name: "Colour", value: "120 ms", use: "Hover and pressed colours" },
  { name: "Menu in", value: "140 ms", use: "Menus and popovers scale in from their button" },
  { name: "Dialog in", value: "180 ms", use: "Dialogs rise and fade in" },
  { name: "Glide", value: "220 ms", use: "Sliding highlights: the section dock, app pickers" },
  { name: "Reveal", value: "240 ms", use: "Height reveals, like the sign-up fields" },
] as const;
