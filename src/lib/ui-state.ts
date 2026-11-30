import { createSignal } from "solid-js";
import type { EditorTool } from "../types/ui";

export const [selectedChar, setSelectedChar] = createSignal("a");
export const [historyOpen, setHistoryOpen] = createSignal(false);
export const [tool, setTool] = createSignal<EditorTool>("select");
/** Once a pen (Apple Pencil) is used, fingers pan and zoom instead of drawing. */
export const [penOnly, setPenOnly] = createSignal(false);
export const [settingsOpen, setSettingsOpen] = createSignal(false);
export const [previewOpen, setPreviewOpen] = createSignal(false);
