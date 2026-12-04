import { DurableObject } from "cloudflare:workers";

/** Marks the error an MCP client gets when no create tab is open, so the server can explain it. */
export const NO_EDITOR = "NO_EDITOR";

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  /** the tab the call went to: only its answer counts */
  socket: WebSocket;
}

interface Tab {
  /** when the tab was last focused while visible; 0 until it has been */
  focusAt: number;
  /** when the sign-in behind this connection ends */
  sessionEnds: number;
}

const tab = (ws: WebSocket) => (ws.deserializeAttachment() as Tab | null) ?? { focusAt: 0, sessionEnds: 0 };

/**
 * One per account: the open create tabs connect here over WebSocket (hibernating while idle), and
 * MCP tool calls are relayed to the tab used most recently, which runs them on its editor.
 * Only the Worker reaches this object, after checking the session and the page's origin.
 */
export class LiveLink extends DurableObject {
  private pending = new Map<string, Pending>();

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
    const sessionEnds = Number(request.headers.get("x-session-ends")) || Date.now() + 60 * 60 * 1000;
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    // a new connection only becomes the target once the user actually focuses that tab
    server.serializeAttachment({ focusAt: 0, sessionEnds } satisfies Tab);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    let data: { type?: string; id?: string; ok?: boolean; result?: unknown; error?: unknown };
    try {
      data = JSON.parse(typeof message === "string" ? message : new TextDecoder().decode(message));
    } catch {
      return;
    }
    if (data.type === "focus") ws.serializeAttachment({ ...tab(ws), focusAt: Date.now() } satisfies Tab);
    else if (data.type === "ping") ws.send('{"type":"pong"}');
    else if (data.type === "result" && typeof data.id === "string") {
      const waiting = this.pending.get(data.id);
      if (!waiting || waiting.socket !== ws) return;
      this.pending.delete(data.id);
      clearTimeout(waiting.timer);
      if (data.ok) waiting.resolve(data.result);
      else waiting.reject(new Error(String(data.error ?? "The editor couldn't do that")));
    }
  }

  webSocketClose(ws: WebSocket, code: number) {
    this.dropCalls(ws, "The create tab closed before it finished. Check the font before trying again.");
    try {
      ws.close(code === 1005 ? 1000 : code, "closing");
    } catch {
      // already closed
    }
  }

  webSocketError(ws: WebSocket) {
    this.dropCalls(ws, "The connection to the create tab broke before it finished. Check the font before trying again.");
  }

  private dropCalls(ws: WebSocket, reason: string) {
    for (const [id, waiting] of this.pending) {
      if (waiting.socket !== ws) continue;
      this.pending.delete(id);
      clearTimeout(waiting.timer);
      waiting.reject(new Error(reason));
    }
  }

  /** The connected tabs whose sign-in is still valid; the rest are closed. */
  private liveTabs(): WebSocket[] {
    const now = Date.now();
    return this.ctx.getWebSockets().filter((ws) => {
      if (tab(ws).sessionEnds > now) return true;
      try { ws.close(4001, "signed out"); } catch { /* gone */ }
      return false;
    });
  }

  /** How many create tabs are connected for this account. */
  tabs(): number {
    return this.liveTabs().length;
  }

  /**
   * Runs a tool in the most recently focused tab and returns its result. The tab gets the time left,
   * so a call it can't start before the agent stops waiting is skipped instead of running late.
   */
  async call(op: string, args: unknown, timeoutMs = 45_000): Promise<unknown> {
    const sockets = this.liveTabs();
    if (!sockets.length) throw new Error(NO_EDITOR);
    const target = sockets.reduce((best, ws) => (tab(ws).focusAt > tab(best).focusAt ? ws : best));
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("The create tab didn't answer in time. It may still be busy; check the font (get_font) before repeating a change."));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, socket: target });
      try {
        // the tab must start the call well before the deadline, so its answer still arrives in time
        target.send(JSON.stringify({ type: "call", id, op, args, startWithin: timeoutMs - 15_000 }));
      } catch {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(new Error(NO_EDITOR));
      }
    });
  }
}
