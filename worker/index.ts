import { OAuthProvider, type OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { getAuth, type AuthEnv } from "./auth";
import { authorize, FONT_SCOPE } from "./authorize";
import { fontRoutes } from "./font-routes";
import type { LiveLink } from "./live";
import { handleMcp, type McpProps } from "./mcp";
import { HttpError, json } from "./utils/http";

export { LiveLink } from "./live";

export interface Env extends AuthEnv {
  LIVE: DurableObjectNamespace<LiveLink>;
  OAUTH_KV: KVNamespace;
}

type AppEnv = Env & { OAUTH_PROVIDER: OAuthHelpers };

async function respond(request: Request, env: AuthEnv & Partial<Env>, url: URL): Promise<Response> {
  try {
    const auth = getAuth(env, url.origin);
    if (url.pathname.startsWith("/api/auth/")) return await auth.handler(request);

    // Check D1 every time so signing out elsewhere revokes font access immediately.
    const session = await auth.api.getSession({ headers: request.headers, query: { disableCookieCache: true } });
    if (!session) throw new HttpError(401, "Sign in to continue");

    // The editor's live link: agents connected over MCP work in this tab.
    if (url.pathname === "/api/live" && env.LIVE) {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") throw new HttpError(426, "Expected a WebSocket");
      return env.LIVE.get(env.LIVE.idFromName(session.user.id)).fetch(request);
    }

    // As before, empty path segments are ignored. Only the second segment is an ID.
    const [resource, id = "", child, extra] = url.pathname.slice("/api/".length).split("/").filter(Boolean);
    const path = [resource, id && ":id", child].filter(Boolean).join("/");
    const route = extra ? undefined : fontRoutes[`${request.method} /${path}`];
    if (!route) throw new HttpError(404, "Not found");
    return await route({ request, db: env.DB, owner: session.user.id, id });
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: "Something went wrong on the server" }, 500);
  }
}

/** Everything that isn't the MCP endpoint or the OAuth machinery: the app's API and the consent page. */
const app: ExportedHandler<AppEnv> = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/authorize") return authorize(request, env);
    if (!url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
    if (import.meta.env.DEV && url.hostname === "localhost") {
      const { timedDatabase, withDbTiming } = await import("./utils/db-timing");
      const local = { ...env, DB: timedDatabase(env.DB) };
      if (request.headers.get("x-db-timing") === "1") return withDbTiming(() => respond(request, local, url));
      return respond(request, local, url);
    }
    return respond(request, env, url);
  },
};

/** /mcp: reached only with a valid access token; the token's props say whose fonts these are. */
const mcp = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext & { props: McpProps }) {
    const origin = new URL(request.url).origin;
    const props = ctx.props;
    if (!props?.userId) return json({ error: "Missing grant" }, 401);
    return handleMcp(request, props, env.LIVE.get(env.LIVE.idFromName(props.userId)), origin);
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
    });
    if (providers.size < 8) providers.set(origin, provider);
  }
  return provider;
}

export default {
  fetch(request, env, ctx) {
    return providerFor(new URL(request.url).origin).fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
