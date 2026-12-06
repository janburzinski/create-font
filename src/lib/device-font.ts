import { createSignal } from "solid-js";
import type { FontDoc } from "../types/font";

/** The font someone works on without an account lives at this address and only in this browser. */
export const DEVICE_FONT_ID = "device";
/** Owner of the device font in the store, standing in for an account id. */
export const DEVICE_OWNER = "this-device";

const KEY = "create:device-font";

const stored = () => { try { return localStorage.getItem(KEY) !== null; } catch { return false; } };
/** The latest copy the browser refused to store (storage full): still moved into an account on sign-in. */
let unsaved: FontDoc | null = null;
const [exists, setExists] = createSignal(stored());
/** Something was made in this browser (reactive). */
export const deviceFontExists = exists;

export function readDeviceFont(): unknown {
  if (unsaved) return unsaved;
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** Returns false when the browser refuses to store it (storage full or blocked). */
export function writeDeviceFont(doc: FontDoc): boolean {
  setExists(true);
  try {
    localStorage.setItem(KEY, JSON.stringify(doc));
    unsaved = null;
    return true;
  } catch {
    unsaved = doc;
    return false;
  }
}

/** Something was made here: worth moving into an account on sign-in. */
export const hasDeviceFont = () => unsaved !== null || stored();

export function forgetDeviceFont() {
  unsaved = null;
  try { localStorage.removeItem(KEY); } catch { /* blocked */ }
  setExists(false);
}

/** The name of the font kept in this browser, if there is one. */
export function deviceFontName(): string | null {
  const raw = readDeviceFont() as { name?: unknown } | null;
  return raw && typeof raw.name === "string" && raw.name.trim() ? raw.name : null;
}

/** Another tab changed the font kept in this browser: its new contents, or null once it's gone. */
export function onDeviceFontChange(run: (raw: string | null) => void) {
  window.addEventListener("storage", (event) => {
    if (event.key !== KEY && event.key !== null) return;
    const raw = event.key === null ? null : event.newValue;
    setExists(raw !== null);
    run(raw);
  });
}
