import { Show, createSignal } from "solid-js";

const KEY = "create:welcomed";
const seen = () => { try { return localStorage.getItem(KEY) !== null; } catch { return true; } };

/** A first visit without an account: what create is, and that the font stays in this browser. */
export function Welcome() {
  const [open, setOpen] = createSignal(!seen());
  const close = () => {
    setOpen(false);
    try { localStorage.setItem(KEY, "1"); } catch { /* blocked: shows again next time */ }
  };
  return (
    <Show when={open()}>
      <aside class="welcome" aria-labelledby="welcome-title">
        <h2 id="welcome-title">Make your own font</h2>
        <p>Shape every letter at once in <b>Design</b>, refine them point by point in <b>Glyphs</b>, or write them by hand in <b>Write</b>. <b>Test</b> exports a real .otf.</p>
        <p class="faint">No account needed: your font is saved in this browser. Sign in to keep it in your account, with version history.</p>
        <div class="welcome-actions">
          <a class="btn btn-sm" href="#/sign-in" onClick={close}>Sign in</a>
          <button class="btn btn-primary btn-sm" onClick={close} autofocus>Start</button>
        </div>
      </aside>
    </Show>
  );
}
