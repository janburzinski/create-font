import type { LiveLink } from "../mcp/live-link";

export interface AuthEnv {
  DB: D1Database;
  BETTER_AUTH_SECRET: string;
  /** Cloudflare Turnstile secret: sign-up needs a solved challenge */
  TURNSTILE_SECRET?: string;
}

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

export interface Env extends AuthEnv, RateLimitEnv {
  LIVE: DurableObjectNamespace<LiveLink>;
  OAUTH_KV: KVNamespace;
}
