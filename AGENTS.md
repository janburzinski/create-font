# create: working in this repo

A font editor: SolidJS + Vite in `src/`, a Cloudflare Worker + D1 in `worker/`. The README explains the features; this file is about where code goes and how to check it.

## Where things go

```
src/
  App.tsx, index.tsx   app shell and routing
  views/               one file per page or section (Design, Glyphs, Write, Test, Library, SignIn, Agents, SoundLab, DesignSystem)
  components/
    chrome/            top bar and account menu
    editor/            canvases and editors used inside a font (Stage, GlyphEditor, GlyphSvg, KerningPanel, RoundingHandles)
    export/            export dialogs and buttons (Font info, Family, Web font, Image)
    library/           library dialogs
    panels/            Preview and History
    ui/                generic controls (Button, Input, Kbd, Chip, Spinner, Icon, Menu, Modal, Popover, RulerSlider, Segmented)
    catalog/           the design system at /design: Playground, Example, one file of pages per group, registry
  lib/
    glyphs/            how letters are drawn: templates, pen strokes, compile, geometry, snapping, rounding, kerning, fitting
    font/              the font document: normalising, metadata, live font payloads
    export/            files out: OTF tables, GPOS, WOFF2 + Brotli, zip, families, CSS, text images, workers
    data/              accounts and saving: store (open font, undo, autosave), API client, drafts, device font, auth
    agent/             agent tools (ops.ts, written once), where they run (live-ops.ts in the tab, worker/mcp/headless.ts on the server), the live link, and the rasterizer for their pictures
    sound/             interface sounds and the Sound lab engine
    app/               app plumbing: router, theme, toasts, UI state, analytics, Turnstile, formatting
  types/               every shared type and interface, by domain (font, glyphs, export, api, agent, ui, sound, editor)
  constants/           shared constants and config, by domain (defaults, charset, glyphs, editor, export, font-info, sounds, ...)
  styles/              app.css imports one file per area, in cascade order
worker/
  index.ts             entry: rate limits, OAuth provider, API routing
  auth.ts              Better Auth (email + password, Turnstile on sign-up)
  analytics.ts         PostHog capture and the /ingest proxy
  routes/              fonts API, OAuth consent page
  mcp/                 MCP server, the LiveLink Durable Object (relays tools to open tabs, or runs them itself), headless.ts (tools on the saved fonts)
  types/ constants/ utils/
migrations/            D1 schema, numbered
scripts/
  checks/              fast checks, no server needed (smoke, kerning, export, web fonts, rounding, curves)
  e2e/                 browser and API suites against a running server
  bench/               benchmarks and the glyph sheet
  sounds/              rebuild public/sounds from the CC0 sources
```

Rules:
- New types go in `types/<domain>.ts`, shared constants in `constants/<domain>.ts`, never inline next to the code that uses them. A constant private to one module (a timeout, a tuning value) can stay in that module.
- Import directly from the file that defines something; no `index.ts` barrels.
- `constants/` and `types/` don't import from `lib/` or `components/`.
- Code that only runs on demand (export, agent tools, sound engine, editor views) is loaded with `import()`; keep it out of the main bundle (about 104 KB today).
- A new generic control goes in `components/ui/` and gets a page in the design system (`components/catalog/`, listed in `registry.ts`), with a Playground for its props and states. New code uses the ui components (`<Button>`, `<Input>`) rather than writing `class="btn …"` by hand.
- The site sends a strict Content-Security-Policy (built into `_headers` by `vite.config.ts`): no `eval`/`new Function`, no inline scripts, third-party origins only where listed.

## Checking a change

```sh
npx tsc --noEmit -p . && npx tsc --noEmit -p worker
bun scripts/checks/smoke.ts && bun scripts/checks/kern-check.ts && bun scripts/checks/export-check.ts && bun scripts/checks/webfont-check.ts && bun scripts/checks/agent-server-check.ts
npx vite build && npx vite preview --port 5201      # then, one preview at a time:
bun scripts/e2e/api-check.ts http://localhost:5201
```

The browser suites (`scripts/e2e/shell-e2e.ts`, `editor-e2e.ts`, `guest-e2e.ts`, `design-e2e.ts`, `mcp-e2e.ts` with `mcp-harness.ts`) need Playwright; their headers say how to run them. Local sign-up uses Cloudflare's always-passing Turnstile test keys (`.dev.vars.example`).

## Deploying

`bun run deploy` (build + `wrangler deploy`). Apply new migrations first with `bun run db:migrate:remote`.