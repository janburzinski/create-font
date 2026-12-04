# create MCP server

Agents (Claude, ChatGPT, Cursor, OpenCode, …) can design fonts in create through MCP. Like Paper's MCP server, they work **live in your open create tab**: you watch letters change, every change is one undo step, and everything saves to your account like your own edits.

## Connect

URL: `https://create.janburzinski.workers.dev/mcp` (Streamable HTTP, OAuth 2.1).

Add it as a remote MCP server in your client. The first time, a create page asks you to sign in and allow the app. Keep create open in a browser tab while the agent works.

- **Claude Code**: `claude mcp add --transport http create https://create.janburzinski.workers.dev/mcp`
- **OpenCode** (`opencode.json`): `"mcp": { "create": { "type": "remote", "url": "https://create.janburzinski.workers.dev/mcp" } }`, then `opencode mcp auth create`
- **Claude Desktop / claude.ai / ChatGPT**: add a custom connector with the URL above.
- **Cursor** (`mcp.json`): `{ "mcpServers": { "create": { "url": "https://create.janburzinski.workers.dev/mcp" } } }`

## Tools

| Tool | What it does |
| --- | --- |
| get_basic_info | Account, the open font, your fonts. Call first. |
| list_fonts, open_font, create_font | Find, open (in your editor) and create fonts |
| get_font, update_font | Metrics, pen and spacing params, presets |
| get_glyphs, set_glyphs, reset_glyphs | Read and draw letters as SVG path data (font units, y up) |
| render_text, render_glyphs | PNG previews: set text, or letters with skeleton and nodes |
| get_kerning, set_kerning | Automatic kerning values and hand adjustments |
| check_font, export_font | Quality report; the installable .otf |
| list_versions, save_version, restore_version | History |
| undo, redo, show | Undo/redo in the editor; move your editor to a view or letter |

## How it works

```mermaid
flowchart LR
  A[MCP client] -- POST /mcp + Bearer token --> W[Worker: workers-oauth-provider]
  W --> D[(LiveLink Durable Object, one per account)]
  D -- WebSocket --> T[your create tab: src/lib/live-ops.ts]
```

- `worker/index.ts`: OAuth provider (`/authorize`, `/oauth/token`, `/oauth/register`, `/.well-known/*`), `/mcp`, `/api/live`
- `worker/mcp.ts`: tools and server instructions; `worker/live.ts`: relay; `worker/authorize.ts`: consent page
- `src/lib/live-link.ts`: the tab's connection; `src/lib/live-ops.ts`: what each tool does

## Testing

```sh
bun scripts/mcp-harness.ts http://localhost:5199 <tmp>   # signs in, OAuth, keeps an editor tab open
bun scripts/mcp-e2e.ts                                   # every tool, end to end
bun scripts/mcp-call.ts <tool> '<json>'                  # call one tool
```
