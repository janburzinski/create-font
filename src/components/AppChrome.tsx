import { Show, createSignal, type JSX } from "solid-js";
import { Menu } from "./ui/Menu";
import { setThemePref, themePref, type ThemePref } from "../lib/theme";
import { userEmail } from "../lib/auth";
import { play, setSoundOn, soundOn } from "../lib/sound";
import { Icon } from "./ui/Icon";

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
          onClose={(refocus) => {
            setOpen(false);
            if (refocus) btn.focus();
          }}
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
        onClick={() => {
          if (soundOn()) play("toggleOff");
          setSoundOn(!soundOn());
        }}
      >
        <Icon name={soundOn() ? "volume" : "volumeOff"} />
      </button>
    </>
  );
}

export function ChromeBar(props: { name?: JSX.Element; center?: JSX.Element; actions?: JSX.Element; settings?: boolean }) {
  return (
    <header class="chrome">
      <div class="chrome-start">
        <a class="wordmark" href="#/" aria-label="create, all fonts">create</a>
        {props.name}
      </div>
      <Show when={props.center}>
        <div class="chrome-center">{props.center}</div>
      </Show>
      <div class="chrome-end">
        {props.actions}
        <Show when={props.settings !== false}>
          <AppSettings />
        </Show>
      </div>
    </header>
  );
}

/** Who's signed in, and the way out. */
export function Account(props: { onSignOut: () => void }) {
  return (
    <>
      <span class="account-email" title="Signed in as">{userEmail()}</span>
      <button class="btn btn-sm" onClick={props.onSignOut}>Sign out</button>
    </>
  );
}

export function LibraryTabs(props: { onSignOut: () => void }) {
  return (
    <nav class="tabbar" aria-label="Sections">
      <a class="tab" href="#/" aria-current="page">Fonts</a>
      <div class="tabbar-actions">
        <Account onSignOut={props.onSignOut} />
      </div>
    </nav>
  );
}
