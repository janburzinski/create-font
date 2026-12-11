/**
 * Calls the create MCP server like any MCP client (Streamable HTTP + OAuth tokens saved by
 * scripts/e2e/mcp-harness.ts). Images and exported fonts are written to files and their paths printed.
 *
 * Usage:
 *   bun scripts/e2e/mcp-call.ts tools                      list tools with their input schemas
 *   bun scripts/e2e/mcp-call.ts <tool> '<json arguments>'  call a tool
 * Env: MCP_ORIGIN (default http://localhost:5199), MCP_DIR (where mcp-auth.json lives and output goes)
 */
import { join } from "node:path";
import { mkdir } from "node:fs/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { FileAuthProvider } from "./mcp-auth";

const origin = process.env.MCP_ORIGIN ?? "http://localhost:5199";
const dir = process.env.MCP_DIR ?? "/private/var/folders/b2/sk0c065j5kzg4n9k5fqwsktw0000gn/T/opencode";
const [tool, rawArgs = "{}"] = process.argv.slice(2);
if (!tool) {
  console.error("usage: bun scripts/e2e/mcp-call.ts tools | <tool> '<json>'");
  process.exit(2);
}

const client = new Client({ name: "create-cli", version: "1.0.0" });
await client.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), { authProvider: new FileAuthProvider(join(dir, "mcp-auth.json"), "http://127.0.0.1:53682/callback") }));

if (tool === "tools") {
  const { tools } = await client.listTools();
  for (const t of tools) console.log(`\n## ${t.name}${t.annotations?.readOnlyHint ? " (read-only)" : ""}\n${t.description}\ninput: ${JSON.stringify(t.inputSchema.properties ?? {})}`);
  await client.close();
  process.exit(0);
}

let args: Record<string, unknown>;
try {
  args = JSON.parse(rawArgs);
} catch {
  console.error("arguments must be JSON");
  process.exit(2);
}
const started = performance.now();
const result = await client.callTool({ name: tool, arguments: args });
const ms = Math.round(performance.now() - started);
const out = join(dir, "mcp-out");
await mkdir(out, { recursive: true });
let n = 0;
const stamp = Date.now();
for (const part of result.content as { type: string; text?: string; data?: string; mimeType?: string; resource?: { uri: string; blob?: string; mimeType?: string } }[]) {
  if (part.type === "text") console.log(part.text);
  else if (part.type === "image") {
    const file = join(out, `${tool}-${stamp}-${n++}.png`);
    await Bun.write(file, Buffer.from(part.data!, "base64"));
    console.log(`[image ${part.mimeType}] ${file}`);
  } else if (part.type === "resource" && part.resource?.blob) {
    const file = join(out, decodeURIComponent(part.resource.uri.split("/").pop() ?? `file-${n++}`));
    await Bun.write(file, Buffer.from(part.resource.blob, "base64"));
    console.log(`[file ${part.resource.mimeType}] ${file} (${Math.round(Buffer.from(part.resource.blob, "base64").length / 1024)} KB)`);
  }
}
console.log(`${result.isError ? "ERROR" : "ok"} · ${ms} ms`);
await client.close();
process.exit(result.isError ? 1 : 0);
