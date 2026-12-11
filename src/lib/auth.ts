import { createRoot } from "solid-js";
import { createAuthClient } from "better-auth/solid";
import { setOnSignedOut } from "./api";

export const authClient = createAuthClient();

export const session = createRoot(() => authClient.useSession());

const recheck = () => authClient.$store.notify("$sessionSignal");
/** the API said the session is gone: re-check it, which shows the sign-in screen if so */
setOnSignedOut(recheck);

export const accountId = () => session().data?.user.id ?? null;
export const userEmail = () => session().data?.user.email ?? "";

// Better Auth tells other tabs about sign-outs only: a signed-out tab checks again when another
// tab signs in, or when it gets focus.
const SIGNED_IN = "create:signed-in";
export function announceSignIn() {
  try { localStorage.setItem(SIGNED_IN, String(Date.now())); } catch { /* storage blocked */ }
}
window.addEventListener("storage", (event) => { if (event.key === SIGNED_IN && !accountId()) recheck(); });
window.addEventListener("focus", () => { if (!accountId() && !session().isPending) recheck(); });

/** Clears what this device kept from before accounts: the old library key and unlabelled drafts. */
export function forgetPreAccountData() {
  for (const k of Object.keys(localStorage)) {
    if (k === "create:key" || k === "inkform:key" || /^create:draft:[^:]+$/.test(k) || k.startsWith("create:draft:signed-out:")) localStorage.removeItem(k);
  }
}

