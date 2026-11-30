import { getAuth, type AuthEnv } from "./auth";
import { fontRoutes } from "./font-routes";
import { HttpError, json } from "./utils/http";

async function respond(request: Request, env: AuthEnv, url: URL): Promise<Response> {
  try {
    const auth = getAuth(env, url.origin);
    if (url.pathname.startsWith("/api/auth/")) return await auth.handler(request);

    // Check D1 every time so signing out elsewhere revokes font access immediately.
    const session = await auth.api.getSession({ headers: request.headers, query: { disableCookieCache: true } });
    if (!session) throw new HttpError(401, "Sign in to continue");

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

export default {
  async fetch(request: Request, env: AuthEnv): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
    if (import.meta.env.DEV && url.hostname === "localhost") {
      const { timedDatabase, withDbTiming } = await import("./utils/db-timing");
      const local = { ...env, DB: timedDatabase(env.DB) };
      if (request.headers.get("x-db-timing") === "1") return withDbTiming(() => respond(request, local, url));
      return respond(request, local, url);
    }
    return respond(request, env, url);
  },
} satisfies ExportedHandler<AuthEnv>;
