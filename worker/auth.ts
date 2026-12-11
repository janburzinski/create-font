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

async function pbkdf2(password: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256));
}

function sameBytes(a: Uint8Array, b: Uint8Array) {
  return a.byteLength === b.byteLength && crypto.subtle.timingSafeEqual(a, b);
}

async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const digest = await pbkdf2(password, salt, ITERATIONS);
  return `pbkdf2-sha256$${ITERATIONS}$${salt.toHex()}$${digest.toHex()}`;
}

async function verifyPassword({ hash, password }: { hash: string; password: string }) {
  const stored = /^pbkdf2-sha256\$(\d+)\$([\da-fA-F]{32})\$([\da-fA-F]{64})$/.exec(hash);
  if (!stored) return false;
  const [, iterations, salt, expected] = stored;
  const digest = await pbkdf2(password, Uint8Array.fromHex(salt), Number(iterations));
  return sameBytes(digest, Uint8Array.fromHex(expected));
}

function codeMatches(given: string, expected: string) {
  return sameBytes(enc.encode(given.trim()), enc.encode(expected.trim()));
}

function makeAuth(env: AuthEnv, origin: string) {
  const inviteCode = env.INVITE_CODE;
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
        const invited = !!inviteCode && !!code && codeMatches(code, inviteCode);
        if (!allowed.has(email) && !invited) {
          throw new APIError("FORBIDDEN", {
            message: code ? "That invite code doesn't work." : "create is invite-only. Enter an invite code to make an account.",
          });
        }
      }),
    },
  });
}

/**
 * A fresh instance per request. Better Auth starts promises the first time it handles a request, and
 * the Workers runtime never settles a promise in a request other than the one that created it, so a
 * shared instance fails every request after its first one in an isolate.
 */
export function getAuth(env: AuthEnv, origin: string) {
  if (!env.BETTER_AUTH_SECRET) throw new Error("BETTER_AUTH_SECRET is not set");
  return makeAuth(env, origin);
}
