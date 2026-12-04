import { createSignal } from "solid-js";

/**
 * The link an agent uses to work in this tab (through the MCP server). While signed in, the tab
 * keeps a WebSocket to the account's live room; tool calls arrive here and run on the open editor,
 * so every change shows up live, takes one undo step and saves like any other edit.
 */

const [agentActive, setAgentActive] = createSignal(false);
/** Whether this tab can take agent calls: off (signed out), connecting, or ready. */
const [linkState, setLinkState] = createSignal<"off" | "connecting" | "ready">("off");
export { agentActive, linkState };

let socket: WebSocket | null = null;
let account: string | null = null;
let retry = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let pingTimer: ReturnType<typeof setInterval> | undefined;
let idleTimer: ReturnType<typeof setTimeout> | undefined;

const send = (message: unknown) => {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
};
// the tab you used last is the one an agent works in
const focused = () => { if (document.visibilityState === "visible") send({ type: "focus" }); };

function connect() {
  if (!account || socket) return;
  const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/live`;
  const ws = new WebSocket(url);
  socket = ws;
  setLinkState("connecting");
  ws.onopen = () => {
    retry = 0;
    setLinkState("ready");
    focused();
    clearInterval(pingTimer);
    pingTimer = setInterval(() => send({ type: "ping" }), 25_000);
  };
  ws.onmessage = async (event) => {
    let message: { type?: string; id?: string; op?: string; args?: Record<string, unknown>; startWithin?: number };
    try { message = JSON.parse(String(event.data)); } catch { return; }
    if (message.type !== "call" || !message.id || !message.op) return;
    // confirm at once, before any queueing, so the server knows this tab is really here
    ws.send(JSON.stringify({ type: "ack", id: message.id }));
    setAgentActive(true);
    clearTimeout(idleTimer);
    const deadline = Date.now() + (message.startWithin ?? 30_000);
    // answer on the connection the call came in on; if it's gone, the server already told the agent
    const reply = (answer: Record<string, unknown>) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "result", id: message.id, ...answer })); };
    try {
      const { runOp } = await import("./live-ops");
      reply({ ok: true, result: await runOp(message.op, message.args ?? {}, deadline) });
    } catch (error) {
      reply({ ok: false, error: error instanceof Error ? error.message : String(error) });
    } finally {
      idleTimer = setTimeout(() => setAgentActive(false), 4000);
    }
  };
  ws.onclose = (event) => {
    // 4001: the sign-in behind this link ended; reconnecting needs a new one (the app re-links)
    if (event.code === 4001) { if (socket === ws) socket = null; clearInterval(pingTimer); setLinkState("off"); return; }
    if (socket === ws || !socket) setLinkState(account ? "connecting" : "off");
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
  setLinkState("off");
  if (id) connect();
}
