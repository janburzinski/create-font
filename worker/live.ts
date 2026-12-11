import { DurableObject } from "cloudflare:workers";

/** Marks the error an MCP client gets when no create tab is open, so the server can explain it. */
export const NO_EDITOR = "NO_EDITOR";

/** A tab must confirm a call this fast, or it's treated as gone (a sleeping laptop, a dropped network). */
const ACK_MS = 4000;
/** Tabs ping every 25 s; one silent for longer than this is gone. */
const SILENT_MS = 70_000;
const PING = '{"type":"ping"}';

type Attempt = { answered: true; value: unknown } | { answered: false };

interface Pending {
  settle: (attempt: Attempt) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  ackTimer: ReturnType<typeof setTimeout>;
  /** the tab the call went to: only its answer counts */
  socket: WebSocket;
  acked: boolean;
}

interface Tab {
  /** when the tab was last focused while visible; 0 until it has been */
  focusAt: number;
  /** when the sign-in behind this connection ends */
  sessionEnds: number;
  /** that sign-in, so signing out elsewhere (which deletes it) ends the link too */
  sessionId?: string;
  connectedAt: number;
}

/** Calls waiting on tabs at once; more means a client is flooding the editor. */
const MAX_PENDING = 8;

const tab = (ws: WebSocket) => (ws.deserializeAttachment() as Tab | null) ?? { focusAt: 0, sessionEnds: 0, connectedAt: 0 };

/**
 * One per account: the open create tabs connect here over WebSocket (hibernating while idle), and
 * MCP tool calls are relayed to the tab used most recently, which runs them on its editor.
 * Only the Worker reaches this object, after checking the session and the page's origin.
 */
export class LiveLink extends DurableObject<{ DB: D1Database }> {
  private pending = new Map<string, Pending>();

  constructor(ctx: DurableObjectState, env: { DB: D1Database }) {
    super(ctx, env);
    // pings are answered without waking the object; their time tells which tabs are still there
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, '{"type":"pong"}'));
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
    const sessionEnds = Number(request.headers.get("x-session-ends")) || Date.now() + 60 * 60 * 1000;
    const sessionId = request.headers.get("x-session-id") ?? undefined;
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    // a new connection only becomes the target once the user actually focuses that tab
    server.serializeAttachment({ focusAt: 0, sessionEnds, sessionId, connectedAt: Date.now() } satisfies Tab);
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
    else if (typeof data.id !== "string") return;
    const waiting = this.pending.get(data.id!);
    if (!waiting || waiting.socket !== ws) return;
    if (data.type === "ack") {
      waiting.acked = true;
      clearTimeout(waiting.ackTimer);
    } else if (data.type === "result") {
      this.finish(data.id!, waiting);
      if (data.ok) waiting.settle({ answered: true, value: data.result });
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

  private finish(id: string, waiting: Pending) {
    this.pending.delete(id);
    clearTimeout(waiting.timer);
    clearTimeout(waiting.ackTimer);
  }

  /** Calls on a tab that went away: unconfirmed ones move on to another tab, started ones fail. */
  private dropCalls(ws: WebSocket, reason: string) {
    for (const [id, waiting] of this.pending) {
      if (waiting.socket !== ws) continue;
      this.finish(id, waiting);
      if (waiting.acked) waiting.reject(new Error(reason));
      else waiting.settle({ answered: false });
    }
  }

  private lastSeen(ws: WebSocket) {
    const t = tab(ws);
    return Math.max(t.connectedAt, t.focusAt, this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0);
  }

  /** The connected tabs whose sign-in is still valid and that still ping; the rest are closed. */
  private liveTabs(): WebSocket[] {
    const now = Date.now();
    return this.ctx.getWebSockets().filter((ws) => {
      if (tab(ws).sessionEnds > now && now - this.lastSeen(ws) < SILENT_MS) return true;
      try { ws.close(4001, tab(ws).sessionEnds > now ? "silent" : "signed out"); } catch { /* gone */ }
      return false;
    });
  }

  /** Tabs whose sign-in still exists: signing out on any device deletes it, and the link closes with it. */
  private async signedIn(tabs: WebSocket[]): Promise<WebSocket[]> {
    const ids = [...new Set(tabs.map((ws) => tab(ws).sessionId).filter((id): id is string => !!id))];
    const { results } = !ids.length ? { results: [] as { id: string }[] } : await this.env.DB.prepare(`SELECT id FROM "session" WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all<{ id: string }>();
    const valid = new Set(results.map((r) => r.id));
    return tabs.filter((ws) => {
      const id = tab(ws).sessionId;
      if (id && valid.has(id)) return true;
      try { ws.close(4001, "signed out"); } catch { /* gone */ }
      return false;
    });
  }

  /** How many create tabs are connected for this account. */
  tabs(): number {
    return this.liveTabs().length;
  }

  /**
   * Runs a tool in the most recently focused tab and returns its result. A tab that doesn't confirm
   * the call quickly is dropped and the next one is tried. The tab gets the time left, so a call it
   * can't start before the agent stops waiting is skipped instead of running late.
   */
  async call(op: string, args: unknown, timeoutMs = 45_000): Promise<unknown> {
    if (this.pending.size >= MAX_PENDING) throw new Error("The create tab is busy with other calls. Wait for them to finish, then try again.");
    const deadline = Date.now() + timeoutMs;
    const tabs = (await this.signedIn(this.liveTabs())).sort((a, b) => tab(b).focusAt - tab(a).focusAt || this.lastSeen(b) - this.lastSeen(a));
    for (const ws of tabs) {
      const attempt = await this.attempt(ws, op, args, deadline);
      if (attempt.answered) return attempt.value;
    }
    throw new Error(NO_EDITOR);
  }

  private attempt(ws: WebSocket, op: string, args: unknown, deadline: number): Promise<Attempt> {
    const id = crypto.randomUUID();
    return new Promise<Attempt>((settle, reject) => {
      const timer = setTimeout(() => {
        const waiting = this.pending.get(id);
        if (waiting) this.finish(id, waiting);
        reject(new Error("The create tab didn't answer in time. It may still be busy; check the font (get_font) before repeating a change."));
      }, Math.max(1000, deadline - Date.now()));
      const ackTimer = setTimeout(() => {
        const waiting = this.pending.get(id);
        if (!waiting || waiting.acked) return;
        this.finish(id, waiting);
        try { ws.close(4000, "no answer"); } catch { /* gone */ }
        settle({ answered: false });
      }, ACK_MS);
      this.pending.set(id, { settle, reject, timer, ackTimer, socket: ws, acked: false });
      try {
        // the tab must start the call well before the deadline, so its answer still arrives in time
        ws.send(JSON.stringify({ type: "call", id, op, args, startWithin: Math.max(1000, deadline - Date.now() - 15_000) }));
      } catch {
        const waiting = this.pending.get(id);
        if (waiting) this.finish(id, waiting);
        settle({ answered: false });
      }
    });
  }
}
