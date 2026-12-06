import { Show, createSignal, type JSX } from "solid-js";
import { Menu } from "./ui/Menu";
import { setThemePref, themePref, type ThemePref } from "../lib/theme";
import { accountId, userEmail } from "../lib/auth";
import { deviceFontExists } from "../lib/device-font";
import { toggleSound, soundOn } from "../lib/sound";
import { Icon } from "./ui/Icon";
import { agentActive } from "../lib/live-link";
import { route } from "../lib/router";

const THEMES: { value: ThemePref; label: string; icon: string }[] = [
  { value: "system", label: "System", icon: "monitor" },
  { value: "light", label: "Light", icon: "sun" },
  { value: "dark", label: "Dark", icon: "moon" },
];

/** Light, dark, or whatever the device is set to. */
function ThemeButton() {
  let btn!: HTMLButtonElement;
  const [open, setOpen] = createSignal(false);
  const current = () => THEMES.find((t) => t.value === themePref())!;
  return (
    <>
      <button
        ref={btn}
        class="btn btn-ghost btn-icon btn-sm"
        aria-label={`Appearance: ${current().label}`}
        title="Appearance"
        aria-haspopup="menu"
        aria-expanded={open()}
        onClick={() => setOpen(!open())}
      >
        <Icon name={current().icon} />
      </button>
      <Show when={open()}>
        <Menu
          anchor={btn}
          label="Appearance"
          anchorToggles
          onClose={() => setOpen(false)}
          items={THEMES.map((t) => ({ label: t.label, icon: t.icon, checked: themePref() === t.value, onSelect: () => setThemePref(t.value) }))}
        />
      </Show>
    </>
  );
}

/** Appearance and sound: the device-level settings. */
export function AppSettings() {
  return (
    <>
      <ThemeButton />
      <button
        class="btn btn-ghost btn-icon btn-sm"
        data-silent
        aria-pressed={soundOn()}
        aria-label={soundOn() ? "Turn interface sounds off" : "Turn interface sounds on"}
        title={soundOn() ? "Sounds on" : "Sounds off"}
        onClick={toggleSound}
      >
        <Icon name={soundOn() ? "volume" : "volumeOff"} />
      </button>
    </>
  );
}

export function ChromeBar(props: { name?: JSX.Element; actions?: JSX.Element }) {
  return (
    <header class="chrome">
      <div class="chrome-start">
        <a class="wordmark" href="#/" aria-label={accountId() ? "create, all fonts" : "create, your font"}>create</a>
        {props.name}
      </div>
      <div class="chrome-end">
        <div class="chrome-tools">
          <Show when={agentActive()}>
            <span class="agent-chip" role="status"><span class="agent-dot" aria-hidden="true" />Agent working</span>
          </Show>
          {props.actions}
        </div>
        <div class="chrome-settings">
          <AppSettings />
        </div>
      </div>
    </header>
  );
}

/** For people working without an account: their font stays in this browser until they sign in. */
export function SignInButton() {
  return (
    <>
      <a class="btn btn-ghost btn-sm chrome-agents" href="#/agents" title="Let AI agents design fonts with you" aria-current={route().name === "agents" ? "page" : undefined}>Agents</a>
      <a class="btn btn-sm" href="#/sign-in" title={deviceFontExists() ? "Move the font from this browser into your account, with version history" : "Keep your fonts in an account, on every device"}>
        {deviceFontExists() ? "Save to account" : "Sign in"}
      </a>
    </>
  );
}

/** Who's signed in, and the way out. */
export function Account(props: { onSignOut: () => void }) {
  return (
    <>
      <span class="account-email" title="Signed in as">{userEmail()}</span>
      <a class="btn btn-ghost btn-sm" href="#/agents" title="Let AI agents design fonts with you" aria-current={route().name === "agents" ? "page" : undefined}>Agents</a>
      <button class="btn btn-sm" onClick={props.onSignOut}>Sign out</button>
    </>
  );
}
