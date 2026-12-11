import { createSignal } from "solid-js";
import type { Toast } from "../../types/ui";
import { play } from "../sound/sound";

// Sonner (and the stylesheet it carries) loads in its own chunk, off the first paint: when the
// page is idle, or with the first toast. Toasts sent before its toaster mounts are replayed by it.
let sonner: Promise<typeof import("solid-sonner")> | undefined;
export const loadSonner = () => (sonner ??= import("solid-sonner"));
const [toasterWanted, setToasterWanted] = createSignal(false);
export { toasterWanted };
export const wantToaster = () => setToasterWanted(true);

/** Shows a message at the bottom of the window. Errors stay longer and play the error sound. */
export function toast(text: string, tone: Toast["tone"] = "info", action?: Toast["action"]) {
  if (tone === "error") play("error");
  wantToaster();
  void loadSonner().then(({ toast: show }) => show(text, {
    duration: tone === "error" ? 7000 : 4000,
    class: tone === "error" ? "error" : undefined,
    action: action && { label: action.label, onClick: () => action.run() },
  }));
}
