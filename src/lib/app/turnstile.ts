import { TURNSTILE_SCRIPT, TURNSTILE_SITEKEY, TURNSTILE_TEST_SITEKEY } from "../../constants/turnstile";

interface TurnstileApi {
  render(el: HTMLElement, options: Record<string, unknown>): string;
  reset(id?: string): void;
  remove(id?: string): void;
}
declare global {
  interface Window { turnstile?: TurnstileApi }
}

let loading: Promise<TurnstileApi> | undefined;

/** Cloudflare's script, loaded only when someone is about to make an account. */
export function loadTurnstile(): Promise<TurnstileApi> {
  return (loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("Turnstile missing")));
    script.onerror = () => {
      loading = undefined;
      reject(new Error("Turnstile failed to load"));
    };
    document.head.appendChild(script);
  }));
}

export const turnstileSitekey = () =>
  location.hostname === "localhost" || location.hostname === "127.0.0.1" ? TURNSTILE_TEST_SITEKEY : TURNSTILE_SITEKEY;
