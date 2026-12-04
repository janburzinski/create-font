import { DurableObject } from "cloudflare:workers";

/** Marks the error an MCP client gets when no create tab is open, so the server can explain it. */
export const NO_EDITOR = "NO_EDITOR";

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface Tab {
  focusAt: number;
}

/**
 * One per account: the open create tabs connect here over WebSocket (hibernating while idle), and
 * MCP tool calls are relayed to the tab used most recently, which runs them on its editor.
 */
export class LiveLink extends DurableObject {
  private pending = new Map<string, Pending>();

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ focusAt: Date.now() } satisfies Tab);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    let data: { type?: string; id?: string; ok?: boolean; result?: unknown; error?: unknown };
    try {
      data = JSON.parse(typeof message === "string" ? message : new TextDecoder().decode(message));
    } catch {
      return;
    }
    if (data.type === "focus") ws.serializeAttachment({ focusAt: Date.now() } satisfies Tab);
    else if (data.type === "ping") ws.send('{"type":"pong"}');
    else if (data.type === "result" && typeof data.id === "string") {
      const waiting = this.pending.get(data.id);
      if (!waiting) return;
      this.pending.delete(data.id);
      clearTimeout(waiting.timer);
      if (data.ok) waiting.resolve(data.result);
      else waiting.reject(new Error(String(data.error ?? "The editor couldn't do that")));
    }
  }

  webSocketClose(ws: WebSocket, code: number) {
    try {
      ws.close(code === 1005 ? 1000 : code, "closing");
    } catch {
      // already closed
    }
  }

  /** How many create tabs are connected for this account. */
  tabs(): number {
    return this.ctx.getWebSockets().length;
  }

  /** Runs a tool in the most recently used tab and returns its result. */
  async call(op: string, args: unknown, timeoutMs = 45_000): Promise<unknown> {
    const sockets = this.ctx.getWebSockets();
    if (!sockets.length) throw new Error(NO_EDITOR);
    const focus = (ws: WebSocket) => (ws.deserializeAttachment() as Tab | null)?.focusAt ?? 0;
    const target = sockets.reduce((best, ws) => (focus(ws) > focus(best) ? ws : best));
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("The create tab didn't answer in time. Is it still open?"));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        target.send(JSON.stringify({ type: "call", id, op, args }));
      } catch {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(new Error(NO_EDITOR));
      }
    });
  }
}
