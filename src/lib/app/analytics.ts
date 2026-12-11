import type { PostHog } from "posthog-js";
import { ANALYTICS_HOSTS, POSTHOG_KEY, POSTHOG_UI } from "../../constants/analytics";

/**
 * Product analytics (PostHog). The SDK loads in its own chunk once the page is idle, or with the
 * first event; events sent before then wait for it. Events go through /ingest on our own domain.
 */
// also imported by the font worker and by scripts, where there is no page
const enabled = typeof window !== "undefined" && ANALYTICS_HOSTS.includes(location.hostname);
let client: Promise<PostHog> | undefined;

function load() {
  return (client ??= import("posthog-js").then(({ default: posthog }) => {
    posthog.init(POSTHOG_KEY, {
      api_host: "/ingest",
      ui_host: POSTHOG_UI,
      defaults: "latest",
      // the app routes with the hash, so page views are sent from the router (see trackPage)
      capture_pageview: false,
      capture_pageleave: true,
      person_profiles: "identified_only",
      capture_exceptions: true,
      capture_performance: { web_vitals: true, network_timing: true },
      respect_dnt: true,
    });
    return posthog;
  }));
}

const later = (fn: (posthog: PostHog) => void) => { if (enabled) void load().then(fn).catch(() => {}); };

/** Starts the SDK when the browser has nothing better to do. */
export function startAnalytics() {
  if (!enabled) return;
  const start = () => void load().catch(() => {});
  if ("requestIdleCallback" in window) requestIdleCallback(start, { timeout: 5000 });
  else setTimeout(start, 2000);
}

export function track(event: string, properties?: Record<string, unknown>) {
  later((posthog) => posthog.capture(event, properties));
}

/** A page view for the current hash route, named by section and view (no font ids). */
export function trackPage(screen: string, view?: string) {
  later((posthog) => posthog.capture("$pageview", { $current_url: location.origin + location.pathname + location.hash, screen, ...(view ? { view } : {}) }));
}

/** Signed in: the same person on every device, matching the server's MCP events. */
export function identify(id: string) {
  later((posthog) => { if (posthog.get_distinct_id() !== id) posthog.identify(id); });
}

/** Signed out: later events belong to nobody until the next sign-in. */
export function forgetIdentity() {
  later((posthog) => posthog.reset());
}
