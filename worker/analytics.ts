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
  const target = new URL(path + url.search, assets ? POSTHOG_ASSETS : POSTHOG_INGEST);
  const headers = new Headers(request.headers);
  for (const name of ["cookie", "authorization", "host"]) headers.delete(name);
  const ip = request.headers.get("cf-connecting-ip");
  if (ip) headers.set("x-forwarded-for", ip);
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  return fetch(target, { method: request.method, headers, body: hasBody ? request.body : undefined, redirect: "manual" });
}
