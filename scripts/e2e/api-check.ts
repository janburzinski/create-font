// Start a local server, then run: bun scripts/e2e/api-check.ts [origin]
import assert from "node:assert/strict";
import { parseEnv } from "node:util";

// Defaults to a build served with `npx vite build && npx vite preview --port 5201`.
const origin = process.argv[2] ?? process.env.API_ORIGIN ?? "http://localhost:5201";
const password = "localtestpassword";
const config = Bun.file(".dev.vars");
const turnstileSecret = Bun.env.TURNSTILE_SECRET ?? (await config.exists() ? parseEnv(await config.text()).TURNSTILE_SECRET : undefined);
assert(turnstileSecret?.startsWith("1x"), "Use Cloudflare's always-passing Turnstile test secret (see .dev.vars.example) for local checks");
// any token passes with the test secret
const human = { "x-turnstile-token": "XXXX.DUMMY.TOKEN.XXXX" };

const ip = "10." + crypto.getRandomValues(new Uint8Array(3)).join(".");
const tag = crypto.randomUUID();
const credentials = { email: "jan@bejanic.de", password, name: "jan" };
const fixture = { name: "API check", doc: { paths: ["M 0 0 L 1 1"] }, glyphCount: 1, preview: null };
const routes: [string, string, unknown?][] = [
  ["GET", "/fonts"],
  ["POST", "/fonts", fixture],
  ["GET", "/fonts/missing"],
  ["PUT", "/fonts/missing", fixture],
  ["DELETE", "/fonts/missing"],
  ["GET", "/fonts/missing/versions"],
  ["POST", "/fonts/missing/versions", fixture],
  ["GET", "/versions/missing"],
  ["PATCH", "/versions/missing", { label: "Check" }],
  ["DELETE", "/versions/missing"],
];

async function request(
  status: number, method: string, path: string,
  options: { cookie?: string; body?: unknown; rawBody?: BodyInit; headers?: HeadersInit } = {},
) {
  const headers = new Headers({ origin, "content-type": "application/json", "cf-connecting-ip": ip });
  new Headers(options.headers).forEach((value, key) => headers.set(key, value));
  if (options.cookie) headers.set("cookie", options.cookie);
  const response = await fetch(origin + "/api" + path, {
    method,
    headers,
    body: options.rawBody ?? JSON.stringify(options.body),
  });
  assert.equal(response.status, status, `${method} ${path}: ${response.status === status ? "" : await response.text()}`);
  return response;
}

function sessionCookies(response: Response) {
  const cookie = response.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
  assert.match(cookie, /better-auth\.session_token=/);
  return cookie;
}

async function run() {
  for (const [method, path, body] of routes) await request(401, method, path, { body });
  assert.equal(await (await request(200, "GET", "/auth/get-session")).json(), null);

  // Use a fresh local DB to exercise the initial allowlisted signup. Re-runs
  // sign in to the same account instead of deleting local auth data.
  const existing = await fetch(origin + "/api/auth/sign-in/email", {
    method: "POST",
    headers: { origin, "content-type": "application/json", "cf-connecting-ip": ip },
    body: JSON.stringify(credentials),
  });
  assert([200, 401].includes(existing.status), "Expected the allowlisted fixture account or a clean local DB");
  const a = sessionCookies(existing.ok ? existing : await request(200, "POST", "/auth/sign-up/email", { body: credentials, headers: human }));
  const bCredentials = { ...credentials, email: `api-check-${tag}@example.test`, name: "Account B" };
  // no Turnstile token, no account
  await request(403, "POST", "/auth/sign-up/email", { body: bCredentials });
  const b = sessionCookies(await request(200, "POST", "/auth/sign-up/email", { body: bCredentials, headers: human }));
  const aToken = a.split("; ").find((pair) => pair.startsWith("better-auth.session_token="))!;
  const tampered = a.replace(aToken, aToken.replace(/=(.)/, (_, char) => `=${char === "x" ? "y" : "x"}`));
  await request(401, "GET", "/fonts", { cookie: tampered });

  const { id, updatedAt } = await (await request(201, "POST", "/fonts", { cookie: a, body: fixture })).json() as { id: string; updatedAt: number };
  const font = "/fonts/" + id;
  const versions = font + "/versions";
  let deleted = false;
  try {
    assert.deepEqual(await (await request(200, "GET", versions, { cookie: a })).json(), []);
    const { id: manualId } = await (await request(201, "POST", versions, {
      cookie: a, body: { ...fixture, label: "Keep" },
    })).json() as { id: string };
    const version = "/versions/" + manualId;

    const listTag = (await request(200, "GET", "/fonts", { cookie: a })).headers.get("etag");
    assert(listTag);
    const first = await request(200, "GET", font, { cookie: a });
    const fontTag = first.headers.get("etag");
    assert(fontTag);
    assert.deepEqual(await first.json(), { id, ...fixture, createdAt: updatedAt, updatedAt });
    assert.match(first.headers.get("cache-control") ?? "", /private, no-cache/);
    assert.match(first.headers.get("vary") ?? "", /\bcookie\b/i);
    const unchanged = await request(304, "GET", `/fonts//${id}//`, { cookie: a, headers: { "if-none-match": `"other", ${fontTag.replace(/^W\//, "")}` } });
    // no payload (some runtimes hand back an empty stream instead of null)
    assert.equal(await unchanged.text(), "");
    assert.equal(unchanged.headers.get("etag"), fontTag);
    assert.equal(unchanged.headers.get("content-type"), null);
    const unsupported = await request(404, "GET", versions + "/extra", { cookie: a });
    assert.deepEqual(await unsupported.json(), { error: "Not found" });
    await request(304, "GET", "/fonts", { cookie: a, headers: { "if-none-match": listTag } });
    const bFonts = await request(200, "GET", "/fonts", { cookie: b, headers: { "if-none-match": listTag } });
    assert.deepEqual(await bFonts.json(), []);

    const crossAccount: [string, string, unknown?][] = [
      ["GET", font], ["PUT", font, fixture], ["DELETE", font],
      ["GET", versions], ["POST", versions, fixture],
      ["GET", version], ["PATCH", version, { label: "Blocked" }], ["DELETE", version],
    ];
    for (const [method, path, body] of crossAccount) {
      await request(404, method, path, { cookie: b, body, headers: { "if-none-match": fontTag } });
    }

    const results = await Promise.all(Array.from({ length: 2 }, async () => {
      const response = await fetch(origin + "/api" + font, {
        method: "PUT",
        headers: { origin, cookie: a, "content-type": "application/json" },
        body: JSON.stringify({ ...fixture, baseUpdatedAt: updatedAt }),
      });
      return { status: response.status, body: await response.json() as { updatedAt: number } };
    }));
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    assert(results[0].body.updatedAt > updatedAt);
    assert.equal(results[0].body.updatedAt, results[1].body.updatedAt);
    const stale = await request(409, "PUT", font, { cookie: a, body: { ...fixture, baseUpdatedAt: updatedAt } });
    assert.deepEqual(await stale.json(), {
      error: "This font was changed somewhere else", updatedAt: results[0].body.updatedAt,
    });

    const oldClient = await request(200, "PUT", font, { cookie: a, body: { ...fixture, name: "Legacy save" } });
    const saved = await oldClient.json() as { updatedAt: number };
    assert(saved.updatedAt > results[0].body.updatedAt);
    const reloaded = await request(200, "GET", font, { cookie: a, headers: { "if-none-match": fontTag } });
    assert.equal((await reloaded.json() as { updatedAt: number }).updatedAt, saved.updatedAt);
    await request(200, "GET", "/fonts", { cookie: a, headers: { "if-none-match": listTag } });

    await request(413, "PUT", font, { cookie: a, body: { doc: { huge: "x".repeat(1_900_000) } } });
    const oversizedStream = new ReadableStream({
      start(controller) {
        const chunk = new Uint8Array(1_000_000).fill(0x20);
        controller.enqueue(chunk);
        controller.enqueue(chunk);
        controller.close();
      },
    });
    assert.deepEqual(await (await request(413, "PUT", font, { cookie: a, rawBody: oversizedStream })).json(),
      { error: "Font is too large to save" });
    assert.deepEqual(await (await request(400, "PUT", font, { cookie: a, body: null })).json(),
      { error: "Expected a JSON object" });
    assert.deepEqual(await (await request(400, "POST", versions, { cookie: a, rawBody: "{" })).json(),
      { error: "Invalid JSON" });
    assert.deepEqual(await (await request(400, "POST", versions, { cookie: a, body: {} })).json(),
      { error: "doc is required" });
    await request(404, "PATCH", "/versions/missing", { cookie: a, body: { label: "Missing" } });
    await request(404, "DELETE", "/versions/missing", { cookie: a });

    const autoIds: string[] = [];
    for (let i = 0; i < 64; i++) {
      const auto = await request(201, "POST", versions, { cookie: a, body: { ...fixture, auto: true, label: `Auto ${i}` } });
      autoIds.push((await auto.json() as { id: string }).id);
    }
    const list = await (await request(200, "GET", versions, { cookie: a })).json() as { id: string; auto: boolean; label: string }[];
    assert.deepEqual(list.filter((v) => v.auto).map((v) => v.id).sort(), autoIds.slice(-60).sort());
    assert.deepEqual(list.filter((v) => !v.auto).map((v) => v.label), ["Keep"]);
    await request(200, "DELETE", font, { cookie: a });
    deleted = true;
    await request(404, "GET", versions, { cookie: a });
    await request(404, "GET", version, { cookie: a });
    await request(404, "GET", "/versions/" + autoIds.at(-1), { cookie: a });
  } finally {
    if (!deleted) await request(200, "DELETE", font, { cookie: a });
    try {
      await request(200, "POST", "/auth/sign-out", { cookie: a, body: {} });
      await request(401, "GET", "/fonts", { cookie: a });
    } finally {
      await request(200, "POST", "/auth/sign-out", { cookie: b, body: {} });
    }
  }

  const rateHeaders = { "cf-connecting-ip": "10." + crypto.getRandomValues(new Uint8Array(3)).join(".") };
  for (let i = 0; i < 10; i++) {
    await request(401, "POST", "/auth/sign-in/email", { headers: rateHeaders, body: { ...credentials, password: "wrongpassword" } });
  }
  await request(429, "POST", "/auth/sign-in/email", { headers: rateHeaders, body: credentials });
  for (let i = 0; i < 5; i++) await request(403, "POST", "/auth/sign-up/email", { headers: rateHeaders, body: bCredentials });
  await request(429, "POST", "/auth/sign-up/email", { headers: rateHeaders, body: bCredentials });
  console.log("API checks passed: auth, isolation, Turnstile gate, rate limits, sign-out, revalidation, concurrency, body errors, and retention.");
}

await run();
