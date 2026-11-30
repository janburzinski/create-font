import { authClient } from "./auth";

/** Saves what's open, signs out, and clears anything kept on this device without an account. */
export async function signOut(saveOpenFont: () => Promise<void>) {
  await saveOpenFont();
  await authClient.signOut();
  for (const k of Object.keys(localStorage)) {
    if (k.startsWith("create:draft:signed-out:")) localStorage.removeItem(k);
  }
}
