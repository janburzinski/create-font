import type { JSX } from "solid-js";
import { userEmail } from "../lib/auth";
import { play, setSoundOn, soundOn } from "../lib/sound";
import { Icon } from "./ui/Icon";

export function ChromeBar(props: { name?: JSX.Element; actions?: JSX.Element }) {
  return (
    <header class="chrome">
      <a class="wordmark" href="#/" aria-label="create, all fonts">create</a>
      {props.name}
      <div class="spacer" />
      {props.actions}
      <button
        class="btn btn-ghost btn-icon btn-sm"
        data-silent
        aria-pressed={soundOn()}
        aria-label={soundOn() ? "Turn interface sounds off" : "Turn interface sounds on"}
        title={soundOn() ? "Sounds on" : "Sounds off"}
        onClick={() => {
          if (soundOn()) play("toggleOff");
          setSoundOn(!soundOn());
        }}
      >
        <Icon name={soundOn() ? "volume" : "volumeOff"} />
      </button>
    </header>
  );
}

export function LibraryTabs(props: { onSignOut: () => void }) {
  return (
    <nav class="tabbar" aria-label="Sections">
      <a class="tab" href="#/" aria-current="page">Fonts</a>
      <div class="tabbar-actions">
        <span class="account-email" title="Signed in as">{userEmail()}</span>
        <button class="btn btn-sm" onClick={props.onSignOut}>Sign out</button>
      </div>
    </nav>
  );
}
