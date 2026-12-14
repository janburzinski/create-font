import { createEffect, createSignal, onCleanup, Show, type JSX } from "solid-js";
import { announceSignIn, authClient } from "../lib/data/auth";
import { deviceFontName, hasDeviceFont } from "../lib/data/device-font";
import { track } from "../lib/app/analytics";
import { loadTurnstile, turnstileSitekey } from "../lib/app/turnstile";

type Mode = "in" | "up";

const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "That email and password don't match.",
  USER_ALREADY_EXISTS: "There's already an account with that email. Sign in instead.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "There's already an account with that email. Sign in instead.",
  PASSWORD_TOO_SHORT: "Use at least 10 characters for your password.",
  INVALID_EMAIL: "Enter a valid email address.",
};

function explain(err: { code?: string; message?: string; status?: number } | null): string {
  if (!err) return "";
  if (err.status === 429) return "Too many tries. Wait a minute, then try again.";
  return (err.code && MESSAGES[err.code]) || err.message || "Something went wrong. Try again.";
}

/** Opens and closes its content by animating its height, so nothing below jumps. */
function Reveal(props: { open: boolean; gap: number; children: JSX.Element }) {
  return (
    <div class="reveal" data-open={props.open} inert={!props.open} aria-hidden={!props.open}>
      <div class="reveal-inner">
        <div style={{ "padding-top": `${props.gap}px` }}>{props.children}</div>
      </div>
    </div>
  );
}

export function SignIn() {
  const [mode, setMode] = createSignal<Mode>("in");
  const [email, setEmail] = createSignal("");
  const [password, setPassword] = createSignal("");
  const [error, setError] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  // Cloudflare Turnstile: a token proves a person filled the sign-up form; each one works once
  const [token, setToken] = createSignal("");
  let challenge!: HTMLDivElement;
  let widget: string | undefined;
  createEffect(() => {
    if (mode() !== "up" || widget) return;
    loadTurnstile().then((turnstile) => {
      if (widget || !challenge) return;
      widget = turnstile.render(challenge, {
        sitekey: turnstileSitekey(),
        action: "turnstile-spin-v2",
        theme: document.documentElement.dataset.theme === "light" ? "light" : "dark",
        size: "flexible",
        callback: (t: string) => { setToken(t); setError(""); },
        "expired-callback": () => setToken(""),
        "error-callback": () => setToken(""),
      });
    }).catch(() => setError("The sign-up check couldn't load. Check your connection, then reload the page."));
  });
  onCleanup(() => { if (widget) window.turnstile?.remove(widget); });
  const freshCheck = () => { setToken(""); if (widget) window.turnstile?.reset(widget); };

  const switchTo = (m: Mode) => {
    setMode(m);
    setError("");
  };

  const submit = async (e: SubmitEvent & { currentTarget: HTMLFormElement }) => {
    e.preventDefault();
    if (busy()) return;
    // Password managers and browser autofill can fill the fields without an input event, so what's
    // in the fields now is what counts.
    const form = new FormData(e.currentTarget);
    setEmail(String(form.get("email") ?? ""));
    setPassword(String(form.get("password") ?? ""));
    if (mode() === "up" && !token()) return setError("One moment: finish the check above the button, then create the account.");
    setBusy(true);
    setError("");
    const mail = email().trim();
    try {
      const res =
        mode() === "in"
          ? await authClient.signIn.email({ email: mail, password: password() })
          : await authClient.signUp.email({
              email: mail,
              password: password(),
              name: mail.split("@")[0] || mail,
              fetchOptions: { headers: { "x-turnstile-token": token() } },
            });
      if (mode() === "up") freshCheck();
      if (res.error) setError(explain(res.error));
      else {
        announceSignIn();
        track(mode() === "in" ? "signed_in" : "signed_up");
      }
    } catch {
      setError("You're offline. Connect to the internet to sign in.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="auth">
      <div class="auth-card">
        <div class="auth-head">
          <h1>{mode() === "in" ? "Sign in" : "Create an account"}</h1>
          <p class="muted">{mode() === "in" ? "Your fonts are on every device you sign in on." : "Free. Your fonts on every device, with history."}</p>
        </div>
        <div class="seg auth-seg" data-mode={mode()} role="group" aria-label="Account">
          <button type="button" aria-pressed={mode() === "in"} onClick={() => switchTo("in")}>Sign in</button>
          <button type="button" aria-pressed={mode() === "up"} onClick={() => switchTo("up")}>Create account</button>
        </div>
        <form class="auth-form" onSubmit={submit}>
          <label class="auth-field">
            <span class="label">Email</span>
            <input class="input" type="email" name="email" autocomplete="username" required value={email()} onInput={(e) => setEmail(e.currentTarget.value)} />
          </label>
          <label class="auth-field">
            <span class="label">Password</span>
            <input
              class="input"
              type="password"
              name="password"
              autocomplete={mode() === "in" ? "current-password" : "new-password"}
              minLength={mode() === "up" ? 10 : undefined}
              required
              value={password()}
              onInput={(e) => setPassword(e.currentTarget.value)}
            />
            <Reveal open={mode() === "up"} gap={6}>
              <span class="help">At least 10 characters.</span>
            </Reveal>
          </label>
          <Reveal open={mode() === "up"} gap={14}>
            <div class="auth-challenge" ref={challenge} />
          </Reveal>
          <Show when={error()}>
            <p class="auth-error" role="alert">{error()}</p>
          </Show>
          <button class="btn btn-primary auth-submit" type="submit" disabled={busy()}>
            {busy() ? (mode() === "in" ? "Signing in…" : "Creating account…") : mode() === "in" ? "Sign in" : "Create account"}
          </button>
        </form>
        <p class="auth-alt">
          <a href="#/f/device/design">Continue without an account</a>
          <Show when={hasDeviceFont()}>
            <span class="faint"> · “{deviceFontName() ?? "Untitled"}” moves into the account you sign in to</span>
          </Show>
        </p>
      </div>
    </div>
  );
}
