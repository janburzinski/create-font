import type { FontDoc } from "../types/font";

/** The font someone works on without an account lives at this address and only in this browser. */
export const DEVICE_FONT_ID = "device";
/** Owner of the device font in the store, standing in for an account id. */
export const DEVICE_OWNER = "this-device";

const KEY = "create:device-font";

export function readDeviceFont(): unknown {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** Returns false when the browser refuses to store it (storage full or blocked). */
export function writeDeviceFont(doc: FontDoc): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(doc));
    return true;
  } catch {
    return false;
  }
}

/** Something was made here: worth moving into an account on sign-in. */
export const hasDeviceFont = () => localStorage.getItem(KEY) !== null;

export const forgetDeviceFont = () => localStorage.removeItem(KEY);
