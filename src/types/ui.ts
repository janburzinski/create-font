import type { JSX } from "solid-js";

export type View = "design" | "glyphs" | "write" | "test";

export type Route =
  | { name: "library" }
  | { name: "sign-in" }
  | { name: "agents" }
  | { name: "sounds" }
  | { name: "font"; id: string; view: View };

export type SaveState = "idle" | "dirty" | "saving" | "saved" | "offline" | "error" | "conflict" | "deleted";

export type EditorTool = "select" | "pen" | "draw" | "erase";

export interface Toast {
  id: number;
  text: string;
  tone: "info" | "error";
  action?: { label: string; run: () => void };
}

export interface OpenFont {
  id: string;
  accountId: string;
  baseUpdatedAt?: number;
  lastSnapshotAt: number;
  changedSinceSnapshot: boolean;
  versionRevision: number;
  saving?: Promise<boolean>;
  resolving?: Promise<void>;
  saveTimer?: ReturnType<typeof setTimeout>;
  draftTimer?: ReturnType<typeof setTimeout>;
}

export interface Draft {
  /** The server revision the draft was made on top of. */
  base?: number;
  doc: unknown;
}

export interface MutateOpts {
  /** Keep a drag or slider change out of history until commit(). */
  transient?: boolean;
}

export type ThemePref = "system" | "light" | "dark";

export type AccountState = "guest" | "signed-in" | "pending";

export interface MenuItem {
  label: string;
  icon?: string;
  hint?: string;
  disabled?: boolean;
  /** makes the item one of a set of choices, ticked when chosen */
  checked?: boolean;
  /** with checked: an on/off setting of its own rather than one of a set */
  checkbox?: boolean;
  /** plays no interface sound of its own */
  silent?: boolean;
  onSelect: () => void;
}

/** A line between groups, or a quiet title over the group below it. */
export type MenuEntry = MenuItem | { separator: true } | { heading: string };

export interface RulerProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  def?: number;
  hint?: string;
  onInput: (v: number) => void;
  onCommit?: () => void;
}

export interface ImageChoice {
  label: string;
  format: "svg" | "png";
  ink: string;
  background?: string;
}

export type ButtonVariant = "default" | "primary" | "ghost" | "danger" | "destructive";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, "aria-pressed"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** an icon before the label */
  icon?: string;
  /** an icon after the label, drawn quieter (a chevron, an arrow) */
  iconEnd?: string;
  /** a square button showing only the icon; the label is kept for screen readers */
  iconOnly?: boolean;
  /** an on/off button: sets aria-pressed */
  pressed?: boolean;
  /** the menu or popover this button opens is open */
  open?: boolean;
}

export interface InputProps extends JSX.InputHTMLAttributes<HTMLInputElement> {
  /** a short right-aligned number field, in mono */
  numeric?: boolean;
}
