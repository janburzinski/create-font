import { OAuthProvider, insufficientScope, type OAuthHelpers, type OAuthResourceAuth } from "@cloudflare/workers-oauth-provider";
import { getAuth } from "./auth";
import { capture, proxyIngest } from "./analytics";
import { authorize } from "./routes/authorize";
import { fontRoutes } from "./routes/fonts";
import type { LiveLink } from "./mcp/live-link";
import { handleMcp } from "./mcp/server";
import { HttpError, json } from "./utils/http";
import { allowed, limitByIp, tooManyRequests } from "./utils/rate-limit";
import type { AuthEnv, RateLimitEnv, Env } from "./types/env";
import type { McpProps } from "./types/mcp";
import { FONT_SCOPE } from "./constants/mcp";

export { LiveLink } from "./mcp/live-link";
type AppEnv = Env & { OAUTH_PROVIDER: OAuthHelpers };

/** One MCP request: generous for a batch of glyphs, small enough that a single call can't stall the editor. */
const MCP_MAX_BODY = 1_000_000;

async function readCapped(request: Request, max: number): Promise<Uint8Array | null> {
  if (!request.body) return new Uint8Array();
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body) {
    size += chunk.byteLength;
    if (size > max) return null;
    parts.push(chunk);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.byteLength; }
  return out;
}

const AUTH_ROUTES = new Set(["/sign-in/email", "/sign-up/email", "/sign-out", "/get-session", "/ok", "/error"]);

async function respond(request: Request, env: AuthEnv & RateLimitEnv & Partial<AppEnv>, url: URL, ctx?: ExecutionContext): Promise<Response> {
  try {
    const auth = getAuth(env, url.origin);
    if (url.pathname.startsWith("/api/auth/")) {
      // only what the app uses; Better Auth's other built-in routes stay off
      if (!AUTH_ROUTES.has(url.pathname.slice("/api/auth".length))) throw new HttpError(404, "Not found");
      return await auth.handler(request);
    }
    // writes only from create's own pages (a cookie alone doesn't prove that); tools without an Origin are fine
    const from = request.headers.get("Origin");
    if (request.method !== "GET" && request.method !== "HEAD" && from !== null && from !== url.origin) throw new HttpError(403, "Not allowed from this page");

    // Check D1 every time so signing out elsewhere revokes font access immediately.
    const session = await auth.api.getSession({ headers: request.headers, query: { disableCookieCache: true } });
    if (!session) throw new HttpError(401, "Sign in to continue");
    // the tab says which account it works for: another tab switching accounts must not redirect its requests
    const expected = request.headers.get("x-create-account");
    if (expected && expected !== session.user.id) throw new HttpError(403, "You're signed in to a different account in another tab. Reload this page.");
    if (!(await allowed(request, env.RL_USER, session.user.id))) return tooManyRequests();
    if (request.method !== "GET" && !(await allowed(request, env.RL_WRITE, session.user.id))) return tooManyRequests();

    // The editor's live link: agents connected over MCP work in this tab.
    if (url.pathname === "/api/live" && env.LIVE) {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") throw new HttpError(426, "Expected a WebSocket");
      // only create's own pages may open it (a cookie alone doesn't prove that)
      if (request.headers.get("Origin") !== url.origin) throw new HttpError(403, "Not allowed from this page");
      const headers = new Headers(request.headers);
      headers.set("x-session-ends", String(new Date(session.session.expiresAt).getTime()));
      headers.set("x-session-id", session.session.id);
      return env.LIVE.get(env.LIVE.idFromName(session.user.id)).fetch(new Request(request, { headers }));
    }

    // Apps connected over MCP, so they can be disconnected
    if (url.pathname.startsWith("/api/connections") && env.OAUTH_PROVIDER) {
      const response = await connections(request, env.OAUTH_PROVIDER, session.user.id, url.pathname.split("/")[3]);
      if (ctx && request.method === "DELETE" && response.ok) capture(ctx, url.origin, session.user.id, "mcp_app_disconnected");
      return response;
    }

    // As before, empty path segments are ignored. Only the second segment is an ID.
    const [resource, id = "", child, extra] = url.pathname.slice("/api/".length).split("/").filter(Boolean);
    const path = [resource, id && ":id", child].filter(Boolean).join("/");
    const route = extra ? undefined : fontRoutes[`${request.method} /${path}`];
    if (!route) throw new HttpError(404, "Not found");
    return await route({ request, db: env.DB, owner: session.user.id, id });
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    if (error instanceof Error && error.message.includes("storage_quota")) return json({ error: "This account has reached its storage limit. Delete some fonts or versions first." }, 409);
    console.error(error);
    return json({ error: "Something went wrong on the server" }, 500);
  }
}

async function connections(request: Request, oauth: OAuthHelpers, userId: string, grantId?: string): Promise<Response> {
  if (request.method === "DELETE" && grantId) {
    await oauth.revokeGrant(grantId, userId);
    return json({ ok: true });
  }
  if (request.method !== "GET" || grantId) throw new HttpError(404, "Not found");
  const grants: Awaited<ReturnType<OAuthHelpers["listUserGrants"]>>["items"] = [];
  let cursor: string | undefined;
  do {
    const page = await oauth.listUserGrants(userId, { cursor, limit: 100 });
    grants.push(...page.items);
    cursor = page.cursor;
  } while (cursor && grants.length < 200);
  const list = await Promise.all(grants.map(async (g) => {
    const client = await oauth.lookupClient(g.clientId).catch(() => null);
    return {
      id: g.id,
      name: client?.clientName || "Unnamed app",
      site: client?.clientUri ? new URL(client.clientUri).host : null,
      staysConnected: g.scope.includes("offline_access"),
      connectedAt: g.createdAt * 1000,
    };
  }));
  return json(list.sort((a, b) => b.connectedAt - a.connectedAt));
}

/** Everything that isn't the MCP endpoint or the OAuth machinery: the app's API and the consent page. */
const app: ExportedHandler<AppEnv> = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/ingest/")) return proxyIngest(request, url);
    if (url.pathname === "/authorize") return authorize(request, env, ctx);
    if (!url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
    if (import.meta.env.DEV && url.hostname === "localhost") {
      const { timedDatabase, withDbTiming } = await import("./utils/db-timing");
      const local = { ...env, DB: timedDatabase(env.DB) };
      if (request.headers.get("x-db-timing") === "1") return withDbTiming(() => respond(request, local, url));
      return respond(request, local, url);
    }
    return respond(request, env, url, ctx);
  },
};

/** The name an MCP client registered with, for grants made before it was stored in props. */
const clientNames = new Map<string, string>();
async function clientName(env: Env, clientId?: string): Promise<string> {
  if (!clientId) return "unknown";
  const known = clientNames.get(clientId);
  if (known) return known;
  const oauth = (env as Partial<AppEnv>).OAUTH_PROVIDER;
  const name = (await oauth?.lookupClient(clientId).catch(() => null))?.clientName || "unknown";
  if (clientNames.size < 500) clientNames.set(clientId, name);
  return name;
}

/** /mcp: reached only with a valid access token; the token's props say whose fonts these are. */
const mcp = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext & { props: McpProps; auth: OAuthResourceAuth }) {
    const origin = new URL(request.url).origin;
    // stateless: no event stream to resume and no session to end
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
    // browsers send Origin; a page on another site must not drive this with a stolen token (MCP transport spec)
    const from = request.headers.get("Origin");
    if (from && from !== origin) return json({ error: "Origin not allowed" }, 403);
    if (Number(request.headers.get("content-length") ?? 0) > MCP_MAX_BODY) return json({ error: "Request too large" }, 413);
    // a missing or wrong Content-Length doesn't get past the limit either
    const bytes = await readCapped(request, MCP_MAX_BODY);
    if (!bytes) return json({ error: "Request too large" }, 413);
    request = new Request(request, { body: bytes });
    const props = ctx.props;
    if (!props?.userId) return json({ error: "Missing grant" }, 401);
    // the provider advertises the required scope; enforcing it is ours
    if (!ctx.auth.scope.includes(FONT_SCOPE)) return insufficientScope(ctx.auth, [FONT_SCOPE]);
    if (!(await allowed(request, env.RL_MCP, props.userId))) return tooManyRequests();
    const client = props.client ?? (await clientName(env, ctx.auth.clientId));
    const track = (event: string, properties: Record<string, unknown>) => capture(ctx, origin, props.userId, event, { client, ...properties });
    return handleMcp(request, { ...props, client: client === "unknown" ? undefined : client }, env.LIVE.get(env.LIVE.idFromName(props.userId)), origin, track);
  },
};

// The provider's resource URL is fixed per origin (the live site, localhost while developing).
const providers = new Map<string, OAuthProvider<Env>>();
function providerFor(origin: string) {
  let provider = providers.get(origin);
  if (!provider) {
    provider = new OAuthProvider<Env>({
      apiRoute: "/mcp",
      apiHandler: mcp as never,
      defaultHandler: app as never,
      authorizeEndpoint: "/authorize",
      tokenEndpoint: "/oauth/token",
      clientRegistrationEndpoint: "/oauth/register",
      scopesSupported: [FONT_SCOPE, "offline_access"],
      requiredScopes: [FONT_SCOPE],
      resourceMetadata: { resource: `${origin}/mcp`, authorization_servers: [origin], resource_name: "create" },
      accessTokenTTL: 60 * 60,
      refreshTokenTTL: 60 * 60 * 24 * 60,
      clientIdMetadataDocumentEnabled: true,
      // only grants where the user chose to stay connected get a refresh token
      tokenExchangeCallback: (options) => (options.grantType === "authorization_code" && !options.scope.includes("offline_access") ? { refreshTokenTTL: 0 } : undefined),
    });
    if (providers.size < 8) providers.set(origin, provider);
  }
  return provider;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const limited = await limitByIp(request, url, env);
    if (limited) return limited;
    return providerFor(url.origin).fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
