import { createRoot } from "solid-js";
import { createAuthClient } from "better-auth/solid";
import { setOnSignedOut } from "./api";

export const authClient = createAuthClient();

export const session = createRoot(() => authClient.useSession());

/** the API said the session is gone: re-check it, which shows the sign-in screen if so */
setOnSignedOut(() => authClient.$store.notify("$sessionSignal"));

export const accountId = () => session().data?.user.id ?? null;
export const userEmail = () => session().data?.user.email ?? "";

/** Clears what this device kept from before accounts: the old library key and unlabelled drafts. */
export function forgetPreAccountData() {
  for (const k of Object.keys(localStorage)) {
    if (k === "create:key" || k === "inkform:key" || /^create:draft:[^:]+$/.test(k) || k.startsWith("create:draft:signed-out:")) localStorage.removeItem(k);
  }
}

