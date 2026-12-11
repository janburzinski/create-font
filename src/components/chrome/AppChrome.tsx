import { Show, createSignal, type JSX } from "solid-js";
import { Menu } from "../ui/Menu";
import { setThemePref, themePref } from "../../lib/app/theme";
import { userEmail } from "../../lib/data/auth";
import { deviceFontExists } from "../../lib/data/device-font";
import { toggleSound, soundOn } from "../../lib/sound/sound";
import { Icon } from "../ui/Icon";
import { agentActive } from "../../lib/agent/live-link";
import { route } from "../../lib/app/router";
import type { ThemePref, AccountState, MenuEntry } from "../../types/ui";

const THEMES: { value: ThemePref; label: string; icon: string }[] = [
  { value: "system", label: "System", icon: "monitor" },
  { value: "light", label: "Light", icon: "sun" },
  { value: "dark", label: "Dark", icon: "moon" },
];

/** Account, agents, appearance and sound, behind one button at the end of the bar. */
function AppMenu(props: { account: AccountState; onSignOut: () => void }) {
  let btn!: HTMLButtonElement;
  const [open, setOpen] = createSignal(false);
  const go = (hash: string) => () => { location.hash = hash; };
  const items = (): MenuEntry[] => {
    const account: MenuEntry[] =
      props.account === "signed-in"
        ? [{ heading: userEmail() }]
        : props.account === "guest" && route().name !== "sign-in"
          ? [deviceFontExists()
            ? { label: "Save to account", icon: "logIn", onSelect: go("#/sign-in") }
            : { label: "Sign in", icon: "logIn", onSelect: go("#/sign-in") }]
          : [];
    return [
      ...account,
      { label: "Agents", icon: "bot", onSelect: go("#/agents") },
      { separator: true },
      { heading: "Appearance" },
      ...THEMES.map((t) => ({ label: t.label, icon: t.icon, checked: themePref() === t.value, onSelect: () => setThemePref(t.value) })),
      { separator: true },
      { label: "Interface sounds", icon: soundOn() ? "volume" : "volumeOff", checked: soundOn(), checkbox: true, silent: true, onSelect: toggleSound },
      ...(props.account === "signed-in" ? [{ separator: true } as const, { label: "Sign out", icon: "logOut", onSelect: props.onSignOut }] : []),
    ];
  };
  const initial = () => userEmail().trim().charAt(0).toUpperCase();
  return (
    <>
      <button
        ref={btn}
        class="btn btn-ghost btn-icon btn-sm app-menu-btn"
        aria-label={props.account === "signed-in" ? `Account and settings, signed in as ${userEmail()}` : "Account and settings"}
        title="Account and settings"
        aria-haspopup="menu"
        aria-expanded={open()}
        onClick={() => setOpen(!open())}
      >
        <Show when={props.account === "signed-in" && initial()} fallback={<Icon name="user" size={22} />}>
          <span class="avatar" aria-hidden="true">{initial()}</span>
        </Show>
      </button>
      <Show when={open()}>
        <Menu anchor={btn} label="Account and settings" anchorToggles onClose={() => setOpen(false)} items={items()} />
      </Show>
    </>
  );
}

export function ChromeBar(props: { name?: JSX.Element; actions?: JSX.Element; account: AccountState; onSignOut: () => void }) {
  return (
    <header class="chrome">
      <div class="chrome-start">
        <a class="wordmark" href="#/" aria-label={props.account === "signed-in" ? "create, all fonts" : "create, your font"}>create</a>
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
          <AppMenu account={props.account} onSignOut={props.onSignOut} />
        </div>
      </div>
    </header>
  );
}