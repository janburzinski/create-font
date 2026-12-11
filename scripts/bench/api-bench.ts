// Run against the local Vite server: bun scripts/bench/api-bench.ts [samples]
const origin = "http://localhost:5201";
const samples = Number(Bun.argv[2] ?? 30);
if (!Number.isInteger(samples) || samples < 1 || samples > 50) throw new Error("Use 1–50 samples per endpoint");

const headers = new Headers({
  origin,
  "content-type": "application/json",
  "cf-connecting-ip": "10." + crypto.getRandomValues(new Uint8Array(3)).join("."),
  "x-db-timing": "1",
});
const credentials = { email: "jan@bejanic.de", password: "localtestpassword", name: "jan" };
const fixture = {
  name: "Benchmark",
  glyphCount: 80,
  doc: { glyphs: Array.from({ length: 80 }, (_, i) => ({ id: i, points: [12, 40, 23, 98, 45, 21], note: "example curve".repeat(3) })) },
  preview: JSON.stringify({ path: "M12.53 24.82 L54.49 37.22 Q63.82 42.37 73.72 13.44 ".repeat(240) }),
};

function send(path: string, method = "GET", body?: unknown, extra?: HeadersInit) {
  const requestHeaders = new Headers(headers);
  new Headers(extra).forEach((value, key) => requestHeaders.set(key, value));
  return fetch(origin + "/api" + path, {
    method,
    headers: requestHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function expect(response: Response, status: number) {
  if (response.status !== status) throw new Error(`${response.url}: expected ${status}, got ${response.status}: ${await response.text()}`);
  return response;
}

type Sample = { ms: number; bytes: number; trips: number; statements: number; schema: number };

function metric(value: string, name: string) {
  const count = value.match(new RegExp(`(?:^|, )${name};desc="(\\d+)"`))?.[1];
  if (count === undefined) throw new Error("Missing D1 metrics; start the local Vite server with DB timing support");
  return Number(count);
}

async function observe(run: () => Promise<Response>, status: number): Promise<Sample> {
  const start = performance.now();
  const response = await expect(await run(), status);
  const bytes = (await response.arrayBuffer()).byteLength;
  const ms = performance.now() - start;
  const timing = response.headers.get("server-timing") ?? "";
  return { ms, bytes, trips: metric(timing, "d1-trips"), statements: metric(timing, "d1-statements"), schema: metric(timing, "d1-schema") };
}

async function bench(label: string, run: () => Promise<Response>, status = 200) {
  for (let i = 0; i < 3; i++) await observe(run, status);
  const results = [];
  for (let i = 0; i < samples; i++) results.push(await observe(run, status));
  const elapsed = results.map(({ ms }) => ms).sort((a, b) => a - b);
  const percentile = (p: number) => elapsed[Math.ceil(p * elapsed.length) - 1].toFixed(2);
  const counts = (key: "trips" | "statements" | "schema" | "bytes") => [...new Set(results.map((sample) => sample[key]))].join("/");
  console.log(`${label.padEnd(31)} ${percentile(0.5).padStart(6)} ${percentile(0.95).padStart(6)}  ${counts("trips").padStart(5)} ${counts("statements").padStart(5)} ${counts("schema").padStart(6)} ${counts("bytes").padStart(9)}`);
}

function cookieHeader(response: Response) {
  return response.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
}

const unauthenticated = await observe(() => send("/fonts"), 401);
console.log(`First unauthenticated GET /fonts: ${JSON.stringify(unauthenticated)}`);
const signIn = await send("/auth/sign-in/email", "POST", credentials);
if (signIn.status !== 200 && signIn.status !== 401) await expect(signIn, 200);
const signedIn = signIn.ok ? signIn : await expect(await send("/auth/sign-up/email", "POST", credentials), 200);
const cookies = cookieHeader(signedIn);
const token = cookies.split("; ").find((pair) => pair.startsWith("better-auth.session_token="));
if (!token) throw new Error("No local session token");
headers.set("cookie", token);

const ids: string[] = [];
try {
  let updatedAt = 0;
  for (let i = 0; i < 8; i++) {
    const response = await expect(await send("/fonts", "POST", fixture), 201);
    const font = await response.json() as { id: string; updatedAt: number };
    ids.push(font.id);
    updatedAt = font.updatedAt;
  }
  const font = `/fonts/${ids.at(-1)}`;
  const versions = font + "/versions";
  const auto = { ...fixture, label: "Auto", auto: true };
  const keep = { ...fixture, label: "Manual" };
  const saved = await expect(await send(versions, "POST", keep), 201);
  const version = `/versions/${(await saved.json() as { id: string }).id}`;
  for (let i = 0; i < 60; i++) await expect(await send(versions, "POST", auto), 201);

  console.log(`\n${samples} sequential samples after 3 warm-ups per row (ms; D1 calls, SQL statements, schema statements, response body bytes)`);
  console.log("Endpoint                           p50    p95  trips   SQL schema     bytes");
  await bench("GET session (token only)", () => send("/auth/get-session"));
  await bench("GET session (cookie cache)", () => send("/auth/get-session", "GET", undefined, { cookie: cookies }));
  await bench("GET fonts", () => send("/fonts"));
  await bench("GET font", () => send(font));
  for (const [label, path] of [["GET fonts (revalidate)", "/fonts"], ["GET font (revalidate)", font]]) {
    const etag = (await expect(await send(path), 200)).headers.get("etag");
    if (!etag) throw new Error(`Missing ETag for ${path}`);
    await bench(label, () => send(path, "GET", undefined, { "if-none-match": etag }), 304);
  }
  await bench("GET versions", () => send(versions));
  await bench("GET version", () => send(version));
  await bench("PUT font", async () => {
    const response = await send(font, "PUT", { ...fixture, baseUpdatedAt: updatedAt });
    if (response.ok) updatedAt = (await response.clone().json() as { updatedAt: number }).updatedAt;
    return response;
  });
  await bench("PUT font (stale)", () => send(font, "PUT", { ...fixture, baseUpdatedAt: 0 }), 409);
  await bench("POST version (auto, cap hit)", () => send(versions, "POST", auto), 201);
  await bench("POST version (manual)", () => send(versions, "POST", keep), 201);
} finally {
  for (const id of ids) await expect(await send(`/fonts/${id}`, "DELETE"), 200);
  await expect(await send("/auth/sign-out", "POST", {}), 200);
}
