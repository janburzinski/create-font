import { createSignal } from "solid-js";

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
  ws.onopen = () => {
    retry = 0;
    focused();
    clearInterval(pingTimer);
    pingTimer = setInterval(() => send({ type: "ping" }), 25_000);
  };
  ws.onmessage = async (event) => {
    let message: { type?: string; id?: string; op?: string; args?: Record<string, unknown> };
    try { message = JSON.parse(String(event.data)); } catch { return; }
    if (message.type !== "call" || !message.id || !message.op) return;
    setAgentActive(true);
    clearTimeout(idleTimer);
    try {
      const { runOp } = await import("./live-ops");
      const result = await runOp(message.op, message.args ?? {});
      send({ type: "result", id: message.id, ok: true, result });
    } catch (error) {
      send({ type: "result", id: message.id, ok: false, error: error instanceof Error ? error.message : String(error) });
    } finally {
      idleTimer = setTimeout(() => setAgentActive(false), 4000);
    }
  };
  ws.onclose = () => {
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
