# create MCP server

Agents (Claude, ChatGPT, Cursor, OpenCode, …) can design fonts in create through MCP. Like Paper's MCP server, they work **live in your open create tab**: you watch letters change, every change is one undo step, and everything saves to your account like your own edits.

## Connect

URL: `https://font-create.janburzinski.de/mcp` (Streamable HTTP, OAuth 2.1).

Add it as a remote MCP server in your client. The first time, a create page asks you to sign in and allow the app; leave **Stay connected** ticked unless you only want an hour. Keep create open in a browser tab while the agent works. **Apps** in the top bar lists connected apps, with Disconnect, and shows this address.

- **Claude Code**: `claude mcp add --transport http create https://font-create.janburzinski.de/mcp`
- **OpenCode** (`opencode.json`): `"mcp": { "create": { "type": "remote", "url": "https://font-create.janburzinski.de/mcp" } }`, then `opencode mcp auth create`
- **Claude Desktop / claude.ai / ChatGPT**: add a custom connector with the URL above.
- **Cursor** (`mcp.json`): `{ "mcpServers": { "create": { "url": "https://font-create.janburzinski.de/mcp" } } }`

## Tools

| Tool | What it does |
| --- | --- |
| get_basic_info | Account, the open font, your fonts. Call first. |
| list_fonts, open_font, create_font | Find, open (in your editor) and create fonts |
| get_font, update_font | Metrics, pen and spacing params, presets |
| get_glyphs, set_glyphs, reset_glyphs | Read and draw letters as SVG path data (font units, y up), or as nodes with pen width and pressure (lossless) |
| render_text, render_glyphs | PNG previews: set text, or letters with skeleton and nodes |
| get_kerning, set_kerning | Automatic kerning values and hand adjustments |
| check_font, export_font | Quality report; the installable .otf, a WOFF2 with its `@font-face` rule, or a family .zip (weights, italics, CSS) |
| list_versions, save_version, restore_version | History |
| undo, redo, show | Undo/redo in the editor; move your editor to a view or letter |

## How it works

```mermaid
flowchart LR
  A[MCP client] -- POST /mcp + Bearer token --> W[Worker: workers-oauth-provider]
  W --> D[(LiveLink Durable Object, one per account)]
  D -- WebSocket --> T[your create tab: src/lib/agent/live-ops.ts]
```

- `worker/index.ts`: OAuth provider (`/authorize`, `/oauth/token`, `/oauth/register`, `/.well-known/*`), `/mcp`, `/api/live`
- `worker/mcp/server.ts`: tools and server instructions; `worker/mcp/live-link.ts`: relay; `worker/routes/authorize.ts`: consent page
- `src/lib/agent/live-link.ts`: the tab's connection; `src/lib/agent/live-ops.ts`: what each tool does

## Safety

- Path input is bounded (20,000 characters, 2,000 commands, points within ±4000), so no input can stall the editor.
- `/api/live` only accepts create's own origin and closes when the sign-in behind it ends; calls go to the tab focused last, and only that tab's answer counts.
- A call the tab can't start before the agent stops waiting is skipped, not run late. Changes report `saved` once stored.
- Reads of a font that isn't open don't move the user's editor; changes open it there.
- Consent grants exactly what it shows: `fonts`, plus `offline_access` (a refresh token) only with Stay connected.

## Testing

```sh
bun scripts/e2e/mcp-harness.ts http://localhost:5199 <tmp>   # signs in, OAuth, keeps an editor tab open
bun scripts/e2e/mcp-e2e.ts                                   # 16 checks: every tool, end to end
bun scripts/e2e/mcp-call.ts <tool> '<json>'                  # call one tool
```
