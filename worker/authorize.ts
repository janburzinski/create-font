import { AuthorizationError, type ConsentDescription, type OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { capture } from "./analytics";
import { getAuth, type AuthEnv } from "./auth";

/** The scope that lets an agent read and edit the user's fonts. */
export const FONT_SCOPE = "fonts";

const escape = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

function page(title: string, body: string, status = 200, headers = new Headers()) {
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  // never inside another site's frame (clickjacking the Allow button), and nothing but its own inline styles;
  // no form-action: Allow redirects to the app's own callback, which can be any scheme the client registered
  headers.set("X-Frame-Options", "DENY");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  if (!headers.has("Content-Security-Policy")) headers.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'");
  return new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · create</title>
<style>
  :root { color-scheme: light dark; --bg: #0a0a0a; --panel: #161616; --line: #2a2a2a; --text: #ededed; --text-2: #a1a1a1; --warn: #f0b35d; --btn: #ededed; --btn-ink: #0a0a0a; }
  @media (prefers-color-scheme: light) { :root { --bg: #f3f3f3; --panel: #ffffff; --line: #dcdcdc; --text: #171717; --text-2: #5e5e5e; --warn: #9a5b00; --btn: #171717; --btn-ink: #ffffff; } }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: var(--bg); color: var(--text); font: 14px/1.5 "Inter Variable", Inter, ui-sans-serif, system-ui, sans-serif; padding: 24px; }
  main { width: min(420px, 100%); background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 24px; display: grid; gap: 14px; }
  .mark { font-weight: 600; letter-spacing: -0.02em; }
  h1 { margin: 0; font-size: 18px; font-weight: 600; letter-spacing: -0.01em; }
  p { margin: 0; color: var(--text-2); }
  strong { color: var(--text); font-weight: 600; }
  ul { margin: 0; padding-left: 18px; color: var(--text-2); }
  .warn { color: var(--warn); }
  .form { display: grid; gap: 14px; }
  .check { display: flex; gap: 10px; align-items: flex-start; color: var(--text-2); cursor: pointer; }
  .check input { margin: 3px 0 0; width: 16px; height: 16px; accent-color: var(--btn); }
  .check input:focus-visible { outline: 2px solid #5b7cff; outline-offset: 2px; }
  .row { display: flex; gap: 8px; justify-content: flex-end; margin-top: 4px; }
  button { font: inherit; font-weight: 500; height: 34px; padding: 0 14px; border-radius: 7px; border: 1px solid var(--line); background: transparent; color: var(--text); cursor: pointer; }
  button.primary { background: var(--btn); color: var(--btn-ink); border-color: var(--btn); }
  button:focus-visible { outline: 2px solid #5b7cff; outline-offset: 2px; }
</style></head><body><main><div class="mark">create</div>${body}</main></body></html>`, { status, headers });
}

function consent(details: ConsentDescription, handle: string, email: string) {
  const name = escape(details.clientName || "An app");
  const origin = details.clientDomain ? `Published by <strong>${escape(details.clientDomain)}</strong>.` : "This app registered itself; its name isn't verified.";
  return `<h1>Allow ${name} to work on your fonts?</h1>
<p>${origin} Access goes to <strong>${escape(details.redirectHost)}</strong>.</p>
${details.redirectIsLoopback ? `<p class="warn">This sends access to an app on your computer. Continue only if you just started connecting from it.</p>` : ""}
<p>Signed in as <strong>${escape(email)}</strong>. ${name} will be able to:</p>
<ul><li>see and open your fonts</li><li>create fonts, draw and change letters, spacing and kerning</li><li>export your fonts</li></ul>
<p>It works in your open create tab, so you see every change and can undo it.</p>
<form method="post" class="form">
  <label class="check"><input type="checkbox" name="stay" value="1" checked> <span><strong>Stay connected</strong><br>Until you disconnect it from your account menu. Otherwise access ends after an hour.</span></label>
  <input type="hidden" name="handle" value="${escape(handle)}">
  <div class="row">
  <button name="decision" value="deny">Deny</button>
  <button name="decision" value="approve" class="primary" autofocus>Allow</button>
  </div>
</form>`;
}

/** GET shows the consent page (after signing in), POST records the answer. */
export async function authorize(request: Request, env: AuthEnv & { OAUTH_PROVIDER: OAuthHelpers }, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const auth = getAuth(env, url.origin);
  const session = await auth.api.getSession({ headers: request.headers, query: { disableCookieCache: true } });
  if (!session) {
    // sign in first, then come straight back to this page
    const next = url.pathname + url.search;
    return Response.redirect(`${url.origin}/?next=${encodeURIComponent(next)}#/sign-in`, 302);
  }
  const oauth = env.OAUTH_PROVIDER;
  try {
    if (request.method === "POST") {
      const form = await request.formData();
      const handle = String(form.get("handle") ?? "");
      if (form.get("decision") !== "approve") {
        const denied = await oauth.denyConsent(request, handle);
        capture(ctx, url.origin, session.user.id, "mcp_app_denied");
        return new Response(null, { status: 302, headers: denied.headers });
      }
      // exactly what the page showed: font access, plus staying connected only if the box was ticked
      const scope = form.get("stay") === "1" ? [FONT_SCOPE, "offline_access"] : [FONT_SCOPE];
      const pending = await oauth.approveConsent(request, handle, { scope });
      const client = (await oauth.lookupClient(pending.request.clientId).catch(() => null))?.clientName || "unknown";
      const { redirectTo } = await oauth.completeAuthorization({
        request: pending.request,
        userId: session.user.id,
        metadata: { email: session.user.email },
        scope,
        props: { userId: session.user.id, email: session.user.email, client },
      });
      capture(ctx, url.origin, session.user.id, "mcp_app_connected", { client, stay_connected: scope.includes("offline_access") });
      pending.headers.set("Location", redirectTo);
      return new Response(null, { status: 302, headers: pending.headers });
    }
    const parsed = await oauth.parseAuthRequest(request);
    const details = await oauth.describeConsent(parsed);
    const begun = await oauth.beginConsent(parsed);
    return page(`Allow ${details.clientName || "this app"}`, consent(details, begun.handle, session.user.email), 200, begun.headers);
  } catch (error) {
    if (error instanceof AuthorizationError && error.redirectTo) return Response.redirect(error.redirectTo, 302);
    if (error instanceof AuthorizationError) {
      return page("Couldn't connect", `<h1>Couldn't connect</h1><p>${escape(error.description || "This request isn't valid any more.")} Start connecting again from your app.</p>`, 400);
    }
    if (error instanceof Error && error.name === "CimdFetchError") {
      return page("Couldn't connect", `<h1>Couldn't connect</h1><p>This app could not be verified.</p>`, 400);
    }
    throw error;
  }
}
