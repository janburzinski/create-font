import { authClient } from "./auth";
import { dropFont, flushSave } from "./store";

/** Saves what's open, signs out, and clears anything kept on this device without an account. */
export async function signOut() {
  await flushSave();
  dropFont();
  await authClient.signOut();
  for (const k of Object.keys(localStorage)) {
    if (k.startsWith("create:draft:signed-out:")) localStorage.removeItem(k);
  }
}
