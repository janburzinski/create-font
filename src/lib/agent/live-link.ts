import { createSignal } from "solid-js";
import type { AgentChangeNote } from "../../types/agent";

/**
 * The link an agent uses to work in this tab (through the MCP server). While signed in, the tab
 * keeps a WebSocket to the account's live room; tool calls arrive here and run on the open editor,
 * so every change shows up live, takes one undo step and saves like any other edit.
 */

const [agentActive, setAgentActive] = createSignal(false);
export { agentActive };

let socket: WebSocket | null = null;
let account: string | null = null;
let retry = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let pingTimer: ReturnType<typeof setInterval> | undefined;
let idleTimer: ReturnType<typeof setTimeout> | undefined;

const UPDATED = "create was just updated and this tab is reloading to the new version. Try again in a few seconds.";
let opsModule: Promise<typeof import("./live-ops") | undefined> | undefined;
/**
 * The code that runs agent calls. It's fetched soon after the link opens, so a deploy later on can't
 * remove the file before the first call needs it. If it's gone anyway, the app reloads the tab
 * (see index.tsx) and the import resolves empty.
 */
function loadOps() {
  opsModule ??= import("./live-ops").catch(() => undefined);
  return opsModule.then((ops) => {
    if (!ops) opsModule = undefined;
    return ops;
  });
}

let openFont: string | null = null;
const send = (message: unknown) => {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
};
/** The font open here: if the tab closes, an agent keeps working on it without naming it. */
export function tellOpenFont(id: string | null) {
  openFont = id;
  if (id) send({ type: "font", id });
}
// the tab you used last is the one an agent works in, on the font open in it
const focused = () => {
  if (document.visibilityState !== "visible") return;
  send({ type: "focus" });
  if (openFont) send({ type: "font", id: openFont });
};
/** Calls this tab confirmed, waiting for the server to say go (it doesn't if it gave up and ran them itself). */
const goAhead = new Map<string, () => void>();

function connect() {
  if (!account || socket) return;
  const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/live`;
  const ws = new WebSocket(url);
  socket = ws;
  ws.onopen = () => {
    retry = 0;
    focused();
    clearInterval(pingTimer);
    pingTimer = setInterval(() => send({ type: "ping" }), 25_000);
    const idle = window.requestIdleCallback ?? ((run: () => void) => setTimeout(run, 1500));
    idle(() => void loadOps());
  };
  ws.onmessage = async (event) => {
    let message: { type?: string; id?: string; op?: string; args?: Record<string, unknown>; startWithin?: number; client?: string; changes?: AgentChangeNote[] };
    try { message = JSON.parse(String(event.data)); } catch { return; }
    if (message.type === "agent-changes" && Array.isArray(message.changes)) {
      const changes = message.changes;
      import("./agent-changes").then(({ noteAgentChanges }) => noteAgentChanges(changes)).catch(() => {});
      return;
    }
    if (message.type === "go" && message.id) { goAhead.get(message.id)?.(); return; }
    if (message.type !== "call" || !message.id || !message.op) return;
    // confirm at once, before any queueing, so the server knows this tab is really here
    ws.send(JSON.stringify({ type: "ack", id: message.id }));
    const id = message.id;
    const allowed = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => { goAhead.delete(id); resolve(false); }, 10_000);
      goAhead.set(id, () => { clearTimeout(timer); goAhead.delete(id); resolve(true); });
    });
    // no go: the server stopped waiting for this tab and ran the call itself
    if (!allowed || ws.readyState !== WebSocket.OPEN) return;
    setAgentActive(true);
    clearTimeout(idleTimer);
    const deadline = Date.now() + (message.startWithin ?? 30_000);
    // answer on the connection the call came in on; if it's gone, the server already told the agent
    const reply = (answer: Record<string, unknown>) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "result", id: message.id, ...answer })); };
    try {
      const ops = await loadOps();
      if (!ops) throw new Error(UPDATED);
      reply({ ok: true, result: await ops.runOp(message.op, message.args ?? {}, deadline, message.client || undefined) });
    } catch (error) {
      reply({ ok: false, error: error instanceof Error ? error.message : String(error) });
    } finally {
      idleTimer = setTimeout(() => setAgentActive(false), 4000);
    }
  };
  ws.onclose = (event) => {
    // 4001: the sign-in behind this link ended; reconnecting needs a new one (the app re-links)
    if (event.code === 4001) { if (socket === ws) socket = null; clearInterval(pingTimer); return; }
    if (socket === ws) socket = null;
    clearInterval(pingTimer);
    if (!account) return;
    // back off up to 30 seconds, and come back at once when the tab returns
    retryTimer = setTimeout(connect, Math.min(30_000, 1000 * 2 ** retry++));
  };
}

addEventListener("focus", focused);
document.addEventListener("visibilitychange", () => {
  focused();
  if (document.visibilityState === "visible" && account && !socket) { clearTimeout(retryTimer); connect(); }
});

/** Follow the signed-in account: connect when there is one, disconnect when it changes or leaves. */
export function linkAccount(id: string | null) {
  if (id === account) return;
  account = id;
  clearTimeout(retryTimer);
  socket?.close();
  socket = null;
  retry = 0;
  if (id) connect();
}
