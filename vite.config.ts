import { createHash } from "node:crypto";
import { defineConfig } from "vite";
import solid from "vite-plugin-solid";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig({
  plugins: [
    solid(),
    cloudflare(),
    {
      name: "static-asset-headers",
      apply: "build",
      applyToEnvironment: (environment) => environment.name === "client",
      generateBundle: {
        order: "post",
        handler(_, bundle) {
          // Exact paths keep an SPA fallback for a missing chunk from being cached for a year.
          const assets = Object.keys(bundle).filter((file) => file.startsWith("assets/")).sort();
          // the one inline script (theme before first paint) is allowed by its hash; nothing else inline runs
          const html = bundle["index.html"];
          const source = html && "source" in html ? String(html.source) : "";
          const hashes = [...source.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`);
          const csp = [
            "default-src 'self'",
            // Cloudflare Web Analytics injects its beacon in production
            ["script-src 'self'", ...hashes, "https://static.cloudflareinsights.com", "https://challenges.cloudflare.com"].join(" "),
            // Turnstile's sign-up check runs in Cloudflare's frame
            "frame-src https://challenges.cloudflare.com",
            "style-src 'self' 'unsafe-inline'",
            "img-src 'self' blob: data:",
            "font-src 'self' data:",
            "connect-src 'self' https://cloudflareinsights.com",
            "worker-src 'self' blob:",
            "media-src 'self' blob:",
            "object-src 'none'",
            "base-uri 'none'",
            "form-action 'self'",
            "frame-ancestors 'none'",
          ].join("; ");
          const security = [
            "/*",
            `  Content-Security-Policy: ${csp}`,
            "  X-Frame-Options: DENY",
            "  X-Content-Type-Options: nosniff",
            "  Referrer-Policy: strict-origin-when-cross-origin",
            "  Strict-Transport-Security: max-age=31536000",
            "  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()",
          ].join("\n");
          const htmlRules = [security, "/\n  Cache-Control: no-cache", "/index.html\n  Cache-Control: no-cache"];
          const assetRules = assets.map((file) => `/${file}\n  Cache-Control: public, max-age=31536000, immutable`);
          if (htmlRules.length + assetRules.length > 100) this.error("Workers static assets support up to 100 header rules.");
          this.emitFile({ type: "asset", fileName: "_headers", source: [...htmlRules, ...assetRules].join("\n\n") + "\n" });
        },
      },
    },
  ],
  build: { target: "es2022" },
  // the Worker bundle is minified too: smaller upload and faster cold starts
  environments: { create: { build: { minify: true } } },
});
