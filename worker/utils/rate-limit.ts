import { json } from "./http";

/** Workers rate limiters (counted at Cloudflare's edge, no database); limits live in wrangler.jsonc. */
export interface RateLimitEnv {
  /** every request a person's IP sends to the Worker */
  RL_IP?: RateLimit;
  /** signing in or up, OAuth tokens and consent, per IP */
  RL_AUTH?: RateLimit;
  /** registering a new MCP app, per IP */
  RL_REGISTER?: RateLimit;
  /** the font API and live link, per account */
  RL_USER?: RateLimit;
  /** saving, creating and deleting, per account */
  RL_WRITE?: RateLimit;
  /** MCP tool calls, per account */
  RL_MCP?: RateLimit;
}

const WAIT_SECONDS = 60;

export function tooManyRequests(): Response {
  return json({ error: "Too many requests. Wait a minute, then try again." }, 429, { "cache-control": "no-store", "retry-after": String(WAIT_SECONDS) });
}

/**
 * Local development isn't limited, so test runs can go fast; x-test-rate-limits turns it on there to try the limits.
 * Cloudflare routes by hostname, so a request can't reach the deployed Worker as localhost.
 */
function exempt(request: Request): boolean {
  const host = new URL(request.url).hostname;
  return (host === "localhost" || host === "127.0.0.1") && !request.headers.has("x-test-rate-limits");
}

/** True when the key is still under its limit. A missing limiter (or one that fails) never blocks. */
export async function allowed(request: Request, limiter: RateLimit | undefined, key: string): Promise<boolean> {
  if (!limiter || exempt(request)) return true;
  try {
    return (await limiter.limit({ key })).success;
  } catch (error) {
    console.error("rate limiter failed", error);
    return true;
  }
}

const AUTH_POSTS = /^\/(api\/auth\/|oauth\/token$)/;

/** The checks that need no account: the IP's overall rate, then the stricter ones for auth and app registration. */
export async function limitByIp(request: Request, url: URL, env: RateLimitEnv): Promise<Response | null> {
  const ip = request.headers.get("cf-connecting-ip") ?? "";
  if (!(await allowed(request, env.RL_IP, ip))) return tooManyRequests();
  if (url.pathname === "/oauth/register" && !(await allowed(request, env.RL_REGISTER, ip))) return tooManyRequests();
  // the consent page counts whether it's shown (GET) or answered (POST)
  const auth = url.pathname === "/authorize" || (request.method === "POST" && AUTH_POSTS.test(url.pathname));
  if (auth && !(await allowed(request, env.RL_AUTH, ip))) return tooManyRequests();
  return null;
}