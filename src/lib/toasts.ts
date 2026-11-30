import { createSignal } from "solid-js";
import type { Toast } from "../types/ui";
import { play } from "./sound";

const [toasts, setToasts] = createSignal<Toast[]>([]);
let toastId = 0;
export function toast(text: string, tone: Toast["tone"] = "info", action?: Toast["action"]) {
  const id = ++toastId;
  if (tone === "error") play("error");
  setToasts((t) => [...t.slice(-2), { id, text, tone, action }]);
  setTimeout(() => dismissToast(id), tone === "error" ? 7000 : 4000);
}
export function dismissToast(id: number) {
  setToasts((t) => t.filter((x) => x.id !== id));
}

export { toasts };
