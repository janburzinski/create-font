import { For, Show, createEffect, createResource, createSignal, on, onCleanup, onMount } from "solid-js";
import { api } from "../lib/data/api";
import { accountId } from "../lib/data/auth";
import { toast } from "../lib/app/toasts";
import { Icon } from "../components/ui/Icon";

const url = `${location.origin}/mcp`;
const address = new URL(url);

interface Client { id: string; label: string; steps: string; code?: string }

const CLIENTS: Client[] = [
  { id: "claude-code", label: "Claude Code", steps: "Run this in a terminal, then type /mcp in Claude Code to sign in.", code: `claude mcp add --transport http create ${url}` },
  { id: "claude", label: "Claude", steps: "In Claude (desktop or web), open Settings, then Connectors, add a custom connector and paste the address above." },
  { id: "cursor", label: "Cursor", steps: "Add this to ~/.cursor/mcp.json, then turn create on under MCP in Cursor's settings.", code: JSON.stringify({ mcpServers: { create: { url } } }, null, 2) },
  { id: "opencode", label: "OpenCode", steps: "Add this to opencode.json, then run opencode mcp auth create.", code: JSON.stringify({ mcp: { create: { type: "remote", url } } }, null, 2) },
  { id: "executor", label: "Executor", steps: "In Executor, connect a service and paste the address above. Agents then reach create's tools through Executor." },
  { id: "other", label: "Other", steps: "Any MCP client that supports remote servers over HTTP with OAuth works: add a server with the address above." },
];

const ABILITIES = [
  { icon: "sliders", title: "Set up fonts", text: "Create and open fonts, pick presets, change the pen, metrics and spacing." },
  { icon: "pen", title: "Draw letters", text: "Read and write any letter as paths. Accented letters follow their base letter." },
  { icon: "eye", title: "See their work", text: "Render words and single letters to check shapes, spacing and kerning." },
  { icon: "download", title: "Finish the font", text: "Adjust kerning, check language coverage and export the .otf." },
  { icon: "history", title: "Stay undoable", text: "Every change is one undo step, and before it changes a font you made, it saves the version from before." },
  { icon: "hand", title: "Work alongside you", text: "With create open, changes show up here as they happen and you can keep editing while the agent works." },
];

const PROMPTS = [
  "Create a geometric sans called Orbit: round bowls, a single-storey a, and tight spacing. Show me Hamburgefonstiv when you're done.",
  "Open my newest font and make the lowercase a little narrower, then check the kerning of AV, To and LT.",
  "Check my font for problems and tell me which languages it still can't set.",
];

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`Copied ${what}`);
  } catch {
    toast("Couldn't copy. Select the text instead.", "error");
  }
}

/** What agents can do in create over MCP, how to connect one, and the apps already connected. */
export function AgentsView() {
  const [client, setClient] = createSignal(CLIENTS[0]);
  let group!: HTMLDivElement;
  let box!: HTMLDivElement;
  const buttons = new Map<string, HTMLButtonElement>();
  const panes = new Map<string, HTMLDivElement>();
  // One highlight slides to the chosen app (across rows when the options wrap). Every app's steps
  // stay on the page, layered, so switching swaps them in one frame and the box eases to the new
  // height: never an empty or half-faded frame.
  const [pill, setPill] = createSignal({ x: 0, y: 0, w: 0, h: 0 });
  const [boxHeight, setBoxHeight] = createSignal<number>();
  const [glide, setGlide] = createSignal(false);
  const measure = () => {
    const b = buttons.get(client().id);
    if (b) setPill({ x: b.offsetLeft, y: b.offsetTop, w: b.offsetWidth, h: b.offsetHeight });
    const pane = panes.get(client().id);
    if (pane) setBoxHeight(pane.offsetHeight + box.offsetHeight - box.clientHeight);
  };
  createEffect(on(client, () => queueMicrotask(measure), { defer: true }));
  onMount(() => {
    measure();
    // the first position is painted in place, not slid into
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => setGlide(true)); });
    const observer = new ResizeObserver(measure);
    observer.observe(group);
    for (const pane of panes.values()) observer.observe(pane);
    onCleanup(() => { cancelAnimationFrame(frame); observer.disconnect(); });
  });
  return (
    <div class="library">
      <div class="agents-inner">
        <div class="lib-hero">
          <div>
            <h1>Agents</h1>
            <p>Let an AI agent design fonts with you. With create open, it works right here and you watch every change; with create closed, it keeps working on your saved fonts. Before it changes a font you made, it saves a version you can go back to in History.</p>
          </div>
        </div>

        <section class="agents-section" aria-labelledby="agents-connect">
          <h2 id="agents-connect">Connect an agent</h2>
          <Show when={!accountId()}>
            <div class="panel agents-signin">
              <span>Agents work on fonts in your account, not on the one kept in this browser. Sign in first, then connect one.</span>
              <a class="btn btn-sm" href="#/sign-in">Sign in</a>
            </div>
          </Show>
          <div class="apps-url">
            <div class="agents-url mono" role="textbox" aria-readonly="true" aria-label="MCP server address" tabIndex={0}>
              <span class="agents-url-scheme">{address.protocol}//</span>
              <span class="agents-url-host">{address.host}</span>
              <span class="agents-url-path">{address.pathname}</span>
            </div>
            <button class="btn" onClick={() => copy(url, "the address")}><Icon name="copy" /> Copy</button>
          </div>
          <div ref={group} class="seg agents-clients" classList={{ glide: glide() }} role="group" aria-label="Your agent app">
            <Show when={pill().w}>
              <span class="agents-pill" aria-hidden="true" style={{ transform: `translate(${pill().x}px, ${pill().y}px)`, width: `${pill().w}px`, height: `${pill().h}px` }} />
            </Show>
            <For each={CLIENTS}>
              {(c) => <button ref={(b) => buttons.set(c.id, b)} aria-pressed={client().id === c.id} onClick={() => setClient(c)}>{c.label}</button>}
            </For>
          </div>
          <div ref={box} class="panel agents-steps" classList={{ glide: glide() }} style={{ height: boxHeight() ? `${boxHeight()}px` : undefined }}>
            <div class="agents-stack">
              <For each={CLIENTS}>
                {(c) => (
                  <div ref={(el) => panes.set(c.id, el)} class="agents-pane" data-active={client().id === c.id} inert={client().id !== c.id} aria-hidden={client().id !== c.id}>
                    <p>{c.steps}</p>
                    <Show when={c.code}>
                      {(code) => (
                        <div class="agents-code">
                          <pre class="mono" tabIndex={0} aria-label={`${c.label} setup`}>{code()}</pre>
                          <button class="btn btn-sm" onClick={() => copy(code(), "the setup")} aria-label={`Copy the ${c.label} setup`}><Icon name="copy" /> Copy</button>
                        </div>
                      )}
                    </Show>
                  </div>
                )}
              </For>
            </div>
          </div>
        </section>

        <section class="agents-section" aria-labelledby="agents-can">
          <h2 id="agents-can">What agents can do</h2>
          <ul class="agents-grid">
            <For each={ABILITIES}>
              {(a) => (
                <li class="panel agents-card">
                  <Icon name={a.icon} />
                  <b>{a.title}</b>
                  <span>{a.text}</span>
                </li>
              )}
            </For>
          </ul>
        </section>

        <section class="agents-section" aria-labelledby="agents-try">
          <h2 id="agents-try">Try asking</h2>
          <ul class="agents-prompts">
            <For each={PROMPTS}>
              {(p) => (
                <li class="panel">
                  <span>{p}</span>
                  <button class="btn btn-ghost btn-icon btn-sm" onClick={() => copy(p, "the prompt")} aria-label="Copy this prompt" title="Copy"><Icon name="copy" /></button>
                </li>
              )}
            </For>
          </ul>
        </section>

        <Show when={accountId()}>
          <ConnectedApps />
        </Show>
      </div>
    </div>
  );
}

function ConnectedApps() {
  const [list, { refetch }] = createResource(() => api.listConnections());
  const [busy, setBusy] = createSignal<string | null>(null);
  const disconnect = async (id: string, name: string) => {
    setBusy(id);
    try {
      await api.disconnect(id);
      toast(`Disconnected ${name}`);
      await refetch();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Couldn't disconnect that app", "error");
    } finally {
      setBusy(null);
    }
  };
  const date = (t: number) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  // only once there is something to disconnect: no heading, empty state or spinner before that
  return (
    <Show when={list.latest?.length}>
      <section class="agents-section" aria-labelledby="agents-apps">
        <h2 id="agents-apps">Connected apps</h2>
        <ul class="apps-list">
          <For each={list.latest}>
            {(app) => (
              <li class="apps-row">
                <div class="apps-info">
                  <b>{app.name}</b>
                  <span class="muted">{[app.site, `connected ${date(app.connectedAt)}`, app.staysConnected ? "stays connected" : "for an hour"].filter(Boolean).join(" · ")}</span>
                </div>
                <button class="btn btn-sm" disabled={busy() === app.id} onClick={() => disconnect(app.id, app.name)} aria-label={`Disconnect ${app.name}`}>Disconnect</button>
              </li>
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
}
