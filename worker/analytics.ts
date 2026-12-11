import { ANALYTICS_HOSTS, POSTHOG_ASSETS, POSTHOG_INGEST, POSTHOG_KEY } from "../src/constants/analytics";

/** Sends one event to PostHog after the response, without slowing it. Only from the live site. */
export function capture(ctx: ExecutionContext, origin: string, distinctId: string, event: string, properties: Record<string, unknown> = {}) {
  if (!ANALYTICS_HOSTS.includes(new URL(origin).hostname)) return;
  ctx.waitUntil(
    fetch(`${POSTHOG_INGEST}/i/v0/e/`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ api_key: POSTHOG_KEY, event, distinct_id: distinctId, timestamp: new Date().toISOString(), properties: { ...properties, $lib: "create-worker" } }),
    }).then(() => undefined, () => undefined),
  );
}

/**
 * /ingest/*: PostHog through our own domain, so blockers that drop third-party analytics don't, and
 * the browser talks to one origin. Our cookies never go along.
 */
export function proxyIngest(request: Request, url: URL): Promise<Response> {
  const path = url.pathname.slice("/ingest".length) || "/";
  const assets = path.startsWith("/static/") || path.startsWith("/array/");
  // set the path on a fixed URL: resolving it as a reference would let "//other.host/..." replace the host
  const target = new URL(assets ? POSTHOG_ASSETS : POSTHOG_INGEST);
  target.pathname = path;
  target.search = url.search;
  if (!target.hostname.endsWith(".posthog.com")) return Promise.resolve(new Response("Not found", { status: 404 }));
  // only what PostHog needs; never our cookies or credentials
  const headers = new Headers();
  for (const name of ["accept", "accept-encoding", "content-type", "content-encoding", "user-agent"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  return fetch(target, { method: request.method, headers, body: hasBody ? request.body : undefined, redirect: "manual" });
}
