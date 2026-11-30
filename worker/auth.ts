import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";

export interface AuthEnv {
  DB: D1Database;
  BETTER_AUTH_SECRET: string;
  /** comma-separated emails that may create an account without an invite code */
  ALLOWED_EMAILS?: string;
  /** anyone with this code may create an account */
  INVITE_CODE?: string;
}

const enc = new TextEncoder();
// Workers cap PBKDF2 at 100k iterations; it runs natively, unlike scrypt in JS, so it fits the CPU budget
const ITERATIONS = 100_000;

const toHex = (buf: ArrayBuffer | Uint8Array) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (hex: string) => new Uint8Array(hex.match(/../g)?.map((h) => parseInt(h, 16)) ?? []);

async function pbkdf2(password: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256));
}

/** compares in constant time so a wrong guess doesn't leak how close it was */
function sameBytes(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2-sha256$${ITERATIONS}$${toHex(salt)}$${toHex(await pbkdf2(password, salt, ITERATIONS))}`;
}

async function verifyPassword({ hash, password }: { hash: string; password: string }) {
  const [algo, iter, salt, expected] = hash.split("$");
  if (algo !== "pbkdf2-sha256" || !iter || !salt || !expected) return false;
  return sameBytes(await pbkdf2(password, fromHex(salt), Number(iter)), fromHex(expected));
}

function codeMatches(given: string, expected: string) {
  return sameBytes(enc.encode(given.trim()), enc.encode(expected.trim()));
}

let cached: { origin: string; auth: ReturnType<typeof makeAuth> } | null = null;

function makeAuth(env: AuthEnv, origin: string) {
  const allowed = new Set((env.ALLOWED_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean));
  return betterAuth({
    appName: "create",
    baseURL: origin,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [origin],
    database: env.DB,
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      minPasswordLength: 10,
      password: { hash: hashPassword, verify: verifyPassword },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 120,
      customRules: {
        "/get-session": false,
        "/ok": false,
        "/sign-in/email": { window: 60, max: 10 },
        "/sign-up/email": { window: 60, max: 5 },
      },
    },
    advanced: {
      database: {
        joins: true,
        // The auth schema is managed by the numbered D1 migrations.
        validateSchema: false,
      },
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip", "x-forwarded-for"] },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/sign-up/email") return;
        const email = String(ctx.body?.email ?? "").trim().toLowerCase();
        const code = ctx.headers?.get("x-invite-code") ?? "";
        const invited = !!env.INVITE_CODE && !!code && codeMatches(code, env.INVITE_CODE);
        if (!allowed.has(email) && !invited) {
          throw new APIError("FORBIDDEN", {
            message: code ? "That invite code doesn't work." : "create is invite-only. Enter an invite code to make an account.",
          });
        }
      }),
    },
  });
}

/** one Better Auth instance per isolate and origin */
export function getAuth(env: AuthEnv, origin: string) {
  if (!env.BETTER_AUTH_SECRET) throw new Error("BETTER_AUTH_SECRET is not set");
  if (cached?.origin !== origin) cached = { origin, auth: makeAuth(env, origin) };
  return cached.auth;
}
