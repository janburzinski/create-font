<img src="docs/brand/avatar.png" alt="" width="96" height="96">

# create

A font studio: shape a typeface with parameters, edit every point, or write it by hand on an iPad. Fonts save as you go, keep a version history, and export as OpenType (.otf), as WOFF2 for the web, or as a whole family of weights and italics.

Live: https://font-create.janburzinski.de

## How it works

Every glyph is a **skeleton**: centre lines drawn by a pen. The pen is an ellipse (round at zero contrast, a flat nib at full contrast), so one set of parameters (weight, contrast, pen angle, width, slant, roundness, wobble, metrics, spacing) reshapes the whole font at once.

- `src/lib/glyphs/template.ts`: the 97 built-in skeletons, written in a small path language that refers to metrics (`x`, `c`, `a`, `d`) and pen size (`h`).
- `src/lib/glyphs/stroke.ts`: expands skeletons into ink with the elliptical pen, then `compile.ts` merges everything with a Clipper union.
- `src/lib/glyphs/fit.ts`: turns handwriting (with Apple Pencil pressure) into editable Bézier skeletons, and fits outlines for "Expand to outline".
- `src/lib/export/otf.ts`: builds the OpenType file with opentype.js and loads it live via `FontFace` for the Test view.
- `src/lib/export/woff2.ts` and `src/lib/export/brotli.ts`: WOFF2 for the web with a small built-in Brotli encoder; `src/lib/export/webfont.ts` builds family members (pen weight per weight class, slant for italics) and their `@font-face` CSS, `src/lib/export/zip.ts` packs them. Run `bun scripts/checks/webfont-check.ts`.
- `worker/index.ts`: a Cloudflare Worker API over D1 for fonts and versions.

## Workspaces

- **Design**: a construction drawing of a sample word. Drag points, drag the blue metric lines, or use the sliders and presets.
- **Glyphs**: point editor with Select (V), Pen (P), Draw (D) and Erase (E), a per-point pen width, corner/smooth handles, sidebearings and Expand to outline.
- **Write**: a big writing pad per letter. Once a pencil is used, fingers pan and zoom instead of drawing, and touches while the pencil draws are ignored.
- **Test**: type with the real compiled font, see a waterfall and the character set, and download the .otf, a WOFF2 with its `@font-face` rule (Web font), or a zip of several weights and italics (Family).

Undo/redo with ⌘Z / ⇧⌘Z, save now with ⌘S. Versions live in History; an automatic one is taken every 10 minutes of editing and before every restore.

## Moving and resizing

- **Design canvas:** click a letter to select it. Drag it sideways to move it closer to or further from its neighbours (only its spacing changes, and it snaps back to even spacing); drag it up or down to move it, snapping to the guide lines. Corner handles resize it, arrow keys nudge it, Esc lets go.
- **Glyphs:** click anywhere on a stroke to grab the whole stroke and drag it; shift-click adds more strokes.


- Hold **⌘** (or turn on **Resize**, for iPad) to get a box around the whole letter, in Glyphs, Write and on the Design canvas. Drag a corner to scale (shift frees the proportions), an edge to stretch, the inside to move; **⌥** resizes from the centre.
- Select two or more points in Glyphs to get a box around just those.
- Everything snaps to the baseline, x-height, cap height, ascender and descender, and to the edges and centres of the rest of the letter. Single points snap to the lines and to other points.
- **Fit to lines** (Write sidebar, Glyphs inspector, Design → Metrics) scales handwritten letters evenly so each sits on the baseline and reaches its line: x-height, ascender, descender or cap height.

## Sounds

Interface sounds are short cuts of real CC0 recordings (`public/sounds`, credits in [docs/sound-credits.md](docs/sound-credits.md)), loaded after the page and played through Web Audio. "Interface sounds" in the account menu (top right) turns them off. **#/sounds** is the Sound lab: audition every candidate, shape it (pitch, level, filters, trim, variation), compare with the old synthesised sounds, and keep a choice on this device or copy the setup as JSON to make it the default in `src/constants/sound-defaults.ts`. `bun scripts/sounds/fetch.ts && bun scripts/sounds/build.ts` rebuilds the files from the sources.

## Accounts

Sign-in uses [Better Auth](https://better-auth.com) (email + password) on the Worker, with its tables in the same D1 database. Fonts belong to the signed-in account, so the same library shows up on every device you sign in on. Each font belongs to exactly one account: the database enforces it (deleting an account deletes its fonts and their history), every query is scoped to the signed-in account, and unsynced drafts on a device are filed per account.

Anyone can make an account. Sign-up is protected by [Cloudflare Turnstile](https://developers.cloudflare.com/turnstile/): the form shows the check, and the Worker verifies the token with Cloudflare before the account is created (`worker/auth.ts`). The sitekey is in `src/constants/turnstile.ts`; on localhost the app uses Cloudflare's always-passing test key. Without `TURNSTILE_SECRET`, nobody can sign up (signed-out use still works).

Secrets (`.dev.vars` locally, copied from `.dev.vars.example`; `wrangler secret put` in production): `BETTER_AUTH_SECRET`, `TURNSTILE_SECRET`.

Edits are also kept in localStorage until the server confirms them, so nothing is lost offline.

## Rate limits

Requests per minute, counted at Cloudflare's edge with [Workers rate limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) (`ratelimits` in `wrangler.jsonc`, checks in `worker/utils/rate-limit.ts`). Over a limit, the Worker answers 429 with `Retry-After: 60`; the editor keeps the change on the device and retries the save.

| What | Per | Limit |
| --- | --- | --- |
| Any request to the Worker (API, MCP, OAuth, analytics proxy) | IP | 300 |
| Sign-in, sign-up, OAuth token and consent | IP | 30 (Better Auth also allows 10 sign-ins) |
| Registering an MCP app | IP | 10 |
| Font API and live link | account | 240 |
| Saving, creating, deleting | account | 90 |
| MCP tool calls | account | 120 |

Local development on `localhost` isn't limited; send `x-test-rate-limits: 1` to try the limits there.

## Develop

Where code goes and how to check a change: [AGENTS.md](AGENTS.md).


```sh
bun install
cp .dev.vars.example .dev.vars   # then fill in the values
bunx wrangler d1 migrations apply create --local
bun run dev                # vite + the worker in workerd, http://localhost:5173
bun scripts/checks/smoke.ts       # compile every glyph for every preset
```

## Deploy

To run your own copy on Cloudflare, create the D1 database and the KV namespace (`wrangler d1 create create`, `wrangler kv namespace create OAUTH_KV`), put their ids into `wrangler.jsonc`, replace the custom domain under `routes` with yours (or remove it to use workers.dev), create a Turnstile widget for your domain (put its sitekey in `src/constants/turnstile.ts`), and set the two secrets with `wrangler secret put`. Analytics only report from the hosts in `src/constants/analytics.ts`.

```sh
bun run db:migrate:remote
bun run deploy             # vite build && wrangler deploy
```

## License

[MIT](LICENSE). The interface sounds are CC0 recordings; see [docs/sound-credits.md](docs/sound-credits.md).
