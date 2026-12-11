import { authClient } from "./auth";
import { forgetPrefetchedFonts } from "./api";

/** Signs out and clears drafts kept on this device without an account. */
export async function signOut() {
  forgetPrefetchedFonts();
  await authClient.signOut();
  for (const k of Object.keys(localStorage)) {
    if (k.startsWith("create:draft:signed-out:")) localStorage.removeItem(k);
  }
}
