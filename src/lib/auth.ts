import { createRoot } from "solid-js";
import { createAuthClient } from "better-auth/solid";
import { api, ApiError, forgetLegacyKey, legacyKey, setOnSignedOut } from "./api";

export const authClient = createAuthClient();

export const session = createRoot(() => authClient.useSession());

/** the API said the session is gone: re-check it, which shows the sign-in screen if so */
setOnSignedOut(() => authClient.$store.notify("$sessionSignal"));

export const userEmail = () => session().data?.user.email ?? "";

/** Fonts made before accounts lived under a per-device key. Move them into this account once. */
export async function claimDeviceLibrary(): Promise<number> {
  const key = legacyKey();
  if (!key) return 0;
  try {
    const { fonts } = await api.claim(key);
    forgetLegacyKey();
    return fonts;
  } catch (e) {
    // a bad key can never be claimed; anything else (offline) tries again next time
    if (e instanceof ApiError && e.status === 400) forgetLegacyKey();
    return 0;
  }
}

export async function signOut() {
  await authClient.signOut();
}
