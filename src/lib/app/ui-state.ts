import { createSignal } from "solid-js";
import type { EditorTool } from "../../types/ui";

export const [selectedChar, setSelectedChar] = createSignal("a");
export const [historyOpen, setHistoryOpen] = createSignal(false);
export const [tool, setTool] = createSignal<EditorTool>("select");
/** Once a pen (Apple Pencil) is used, fingers pan and zoom instead of drawing. */
export const [penOnly, setPenOnly] = createSignal(false);
/** the full-screen preview */
export const [previewOpen, setPreviewOpen] = createSignal(false);

/** the preview docked on the right, next to whatever view is open */
export const [previewDocked, _setPreviewDocked] = createSignal(localStorage.getItem("create:dock") === "1");
export const setPreviewDocked = (on: boolean) => {
  _setPreviewDocked(on);
  localStorage.setItem("create:dock", on ? "1" : "0");
};

const DOCK_MIN = 300;
export const [dockWidth, _setDockWidth] = createSignal(Math.max(DOCK_MIN, Number(localStorage.getItem("create:dock-w")) || 440));
export const setDockWidth = (w: number) => {
  const next = Math.round(Math.max(DOCK_MIN, Math.min(w, window.innerWidth * 0.6)));
  _setDockWidth(next);
  localStorage.setItem("create:dock-w", String(next));
};

/** below this the work area would get too cramped to share with a side panel */
const DOCK_MIN_WINDOW = 900;
const [winW, setWinW] = createSignal(window.innerWidth);
window.addEventListener("resize", () => setWinW(window.innerWidth));
export const canDock = () => winW() >= DOCK_MIN_WINDOW;
