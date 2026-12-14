import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/cfworker";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { LiveLink } from "./live-link";
import type { McpProps, Track } from "../types/mcp";
import type { OpResult } from "../../src/types/agent";

const INSTRUCTIONS = `create is a font editor. These tools work on the user's fonts with or without create open:
- If create is open in a browser tab, they work live in that tab: every change appears in the editor as you make it, takes one undo step, and saves to the account like any edit the user makes.
- If it isn't, they work on the saved fonts directly, with the same results; undo and redo still work for your changes. The user sees them when they open create, with a version from before your changes in History.
Either way, your first change to a font in a while saves a version from before it ("Before <your app>'s changes"), so the user can always go back. save_version adds named checkpoints they can restore.

Start with get_basic_info: it says where you're working. Then open_font (or create_font) and get_font.`;

const INSTRUCTIONS_MORE = `

How a font is built
- Letters are drawn as pen strokes: each glyph is a skeleton of centre-line paths, and the pen (params: weight, contrast, penAngle, cap, join, ...) draws ink along them. Change the pen with update_font and every letter follows. kind:"fill" paths are solid shapes instead (dots, filled forms).
- Coordinates are font units, 1000 per em, y pointing UP, baseline at y=0. Defaults: x-height 500, cap height 700, ascender 760, descender -230. A stroke's ink extends weight/2 around its centre line, so keep centre lines about weight/2 inside the lines you want ink to reach.
- Template letters are built-in recipes that follow the params; set_glyphs replaces a letter with your own paths. Accented letters (é, ł, ň, …) are composites of their base letter plus marks and follow it automatically: draw the base letter, not every accented one.
- Spacing: advance = ink width + 2 × params.spacing + lsb + rsb. Accented letters start from their base letter's lsb/rsb, so spacing e also spaces é. Kerning is automatic from the shapes (params.kerning is its strength), and set_kerning adds adjustments per pair of base letters.

Drawing well
- Read before you write: get_glyphs returns each letter's paths as SVG path data in the same coordinates. Edit those, or write your own (M L H V C S Q T A Z). Handwritten letters carry pen width and pressure per point that SVG can't hold: read them with format:"nodes" and write the nodes back to keep them exactly.
- Look at your work: render_glyphs shows letters with their skeleton, nodes and guide lines; render_text shows words set with real spacing and kerning. Check after every few changes.
- Change many letters in one set_glyphs call; it's a single undo step. Use undo if a change was wrong.
- Keep the user oriented: show moves their editor to a view or letter.

The user's editor
- Reading a font that isn't open (fontId) doesn't move the user's editor. Changing one opens it there, so they can watch.
- Every change reports saved:true once it's stored in the account. undo/redo cover the font open in the editor since it was opened.
- If a call times out, check the font before repeating a change: the tab may have been busy.`;
const ALL_INSTRUCTIONS = INSTRUCTIONS + "\n" + INSTRUCTIONS_MORE;

const fontId = z.string().optional().describe("Font to work on. Omit to use the font open in the editor (without an open editor: the last font you opened, created, changed or undid, or the one the user last had open). Reading another font leaves the editor alone; changing it opens it there.");
const node = z.object({
  x: z.number(), y: z.number(),
  hi: z.tuple([z.number(), z.number()]).optional().describe("Incoming handle, relative to the point."),
  ho: z.tuple([z.number(), z.number()]).optional().describe("Outgoing handle, relative to the point."),
  w: z.number().optional().describe("Pen width here, × the font's weight (0.05–4)."),
  p: z.number().optional().describe("Pen pressure here, 0–1 (handwriting)."),
  corner: z.boolean().optional(),
  round: z.number().optional().describe("Rounds this corner, 0–400."),
});
const charsIn = z.union([z.string(), z.array(z.string())]).describe('Characters, as a string ("abc") or an array (["a","b"]).');

function toResult(result: OpResult): CallToolResult {
  const content: CallToolResult["content"] = [];
  if (result.summary) content.push({ type: "text", text: result.summary });
  if (result.data !== undefined) content.push({ type: "text", text: JSON.stringify(result.data, null, 1) });
  for (const image of result.images ?? []) content.push({ type: "image", data: image.data, mimeType: image.mimeType });
  for (const file of result.files ?? []) {
    content.push({ type: "resource", resource: { uri: `create://exports/${encodeURIComponent(file.name)}`, mimeType: file.mimeType, blob: file.data } });
  }
  if (!content.length) content.push({ type: "text", text: "Done." });
  return { content };
}

function buildServer(props: McpProps, live: DurableObjectStub<LiveLink>, origin: string, track: Track = () => {}) {
  const server = new McpServer(
    { name: "create", title: "create: font editor", version: "1.0.0", websiteUrl: origin },
    { instructions: ALL_INSTRUCTIONS, jsonSchemaValidator: new CfWorkerJsonSchemaValidator(), capabilities: { tools: {} } },
  );

  const tool = <Shape extends z.ZodRawShape>(
    name: string,
    config: { title: string; description: string; input: Shape; readOnly?: boolean; destructive?: boolean },
  ) => {
    server.registerTool(
      name,
      {
        title: config.title,
        description: config.description,
        inputSchema: config.input,
        annotations: { readOnlyHint: config.readOnly ?? false, destructiveHint: config.destructive ?? false, openWorldHint: false },
      },
      (async (args: Record<string, unknown>): Promise<CallToolResult> => {
        const started = Date.now();
        try {
          const { where, result } = await live.call(name, args, { userId: props.userId, email: props.email, origin, client: props.client });
          track("mcp_tool_called", { tool: name, ok: true, where, duration_ms: Date.now() - started });
          return toResult(result);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          track("mcp_tool_called", { tool: name, ok: false, duration_ms: Date.now() - started });
          return { isError: true, content: [{ type: "text", text: message }] };
        }
      }) as never,
    );
  };

  tool("get_basic_info", {
    title: "Get basic info",
    description: "Call this first. Returns the signed-in account, where tools work right now (live in the user's open create tab, or on the saved fonts when create isn't open), the font open in the editor (id, name, view, selected letter, save state) or the one you're working on, the user's fonts, the presets and the editor views. The user sees and controls the open editor; it can change between calls.",
    input: {},
    readOnly: true,
  });
  tool("list_fonts", { title: "List fonts", description: "Lists the user's fonts with id, name, glyph count and last change, newest first. Use an id with open_font or as fontId.", input: {}, readOnly: true });
  tool("open_font", {
    title: "Open font",
    description: "Opens a font in the user's editor if create is open (they see it switch); without an open editor it becomes the font tools use when fontId is omitted. Returns its details like get_font, without the ranges. Optional view: design, glyphs, write or test.",
    input: { fontId: z.string().describe("Font id from list_fonts."), view: z.enum(["design", "glyphs", "write", "test"]).optional() },
  });
  tool("create_font", {
    title: "Create font",
    description: 'Creates a font in the user\'s account and opens it. start "template" (default) begins with a complete built-in alphabet that follows the pen settings; "blank" begins empty (accented letters still follow their base letters once drawn). Optional preset: Geometric, Hairline, Black, Broad nib, Squarish, Marker.',
    input: { name: z.string().max(80).describe("Font name."), start: z.enum(["template", "blank"]).optional(), preset: z.string().optional() },
  });
  tool("get_font", {
    title: "Get font",
    description: "The font's name, metrics, pen and spacing params with their allowed ranges, the matching preset, kerning strength and hand adjustments, and every character group with which letters are template, composite, edited, handwritten or missing.",
    input: { fontId },
    readOnly: true,
  });
  tool("update_font", {
    title: "Update font",
    description: "Changes font-wide settings in one undo step: name, sample text, a preset, any params (weight 8–240, contrast 0–1, penAngle -90–90, pressure 0–1, width 0.5–1.7, slant -20–30, roundness 0–1, wobble 0–40, spacing -20–200, wordSpace 80–600, overshoot 0–40, kerning 0–1.5, cap round|flat|square, join round|miter|bevel) and metrics (ascender, capHeight, xHeight, descender). Params change every template letter and the pen of every drawn letter. Out-of-range values are clamped and reported. info sets what the exported font says about itself (family, style, weight class, italic, version, designer, copyright, license); the result shows how it will be listed (exportsAs).",
    input: {
      fontId,
      name: z.string().max(80).optional(),
      sample: z.string().max(200).optional().describe("Sample text shown on the Design stage."),
      preset: z.string().optional().describe("Applied before params."),
      params: z.record(z.string(), z.union([z.number(), z.string()])).optional(),
      metrics: z.record(z.string(), z.number()).optional(),
      info: z.object({
        family: z.string().max(63).nullable().optional(),
        style: z.string().max(63).nullable().optional().describe("Custom style name; default is the weight's name plus Italic."),
        weight: z.number().nullable().optional().describe("Weight class 100–900 in steps of 100; null for automatic (from the pen weight)."),
        italic: z.boolean().nullable().optional().describe("null for automatic (slant above 0.5°)."),
        version: z.string().nullable().optional().describe('"1.000"'),
        designer: z.string().nullable().optional(),
        designerUrl: z.string().nullable().optional(),
        manufacturer: z.string().nullable().optional(),
        vendorUrl: z.string().nullable().optional(),
        vendorId: z.string().nullable().optional(),
        copyright: z.string().nullable().optional(),
        trademark: z.string().nullable().optional(),
        license: z.string().nullable().optional().describe('License text, or "OFL" for the SIL Open Font License 1.1.'),
        licenseUrl: z.string().nullable().optional(),
        embedding: z.enum(["installable", "editable", "preview", "restricted"]).nullable().optional(),
        description: z.string().nullable().optional(),
      }).optional().describe("Font info written into the exported font: names, style linking, credits, license. null resets a field."),
    },
  });
  tool("get_glyphs", {
    title: "Get glyphs",
    description: 'Reads letters: status (template, composite, edited, handwritten, space, missing), spacing (lsb, rsb, advance, sideSpace), ink bounds, kerning class, and paths that set_glyphs accepts back unchanged. format "svg" (default) gives SVG path data (font units, y up, baseline 0); "nodes" gives points with handles, pen width and pressure, lossless for handwritten letters. Template letters return their current recipe, so you can start from them. Up to 60 characters; paths:false skips the paths.',
    input: { fontId, chars: charsIn, paths: z.boolean().optional(), format: z.enum(["svg", "nodes"]).optional() },
    readOnly: true,
  });
  tool("set_glyphs", {
    title: "Set glyphs",
    description: 'Draws or adjusts up to 60 letters in one undo step. For each: char, and optionally paths (SVG path data in font units, y UP, baseline 0, or {nodes} as from get_glyphs format:"nodes"; kind "stroke" (default) is a pen centre line, "fill" a solid shape), lsb/rsb (extra side space, -400–600; for accented letters, added to the base letter\'s) and cornerRadius (rounds the letter\'s sharp corners before the pen draws). Passing paths replaces the letter (an accented letter then stops following its base); omitting them keeps its shape and only changes spacing. Limits per path: 20,000 characters, 2,000 commands, points within ±4000. Returns each letter\'s advance and ink bounds, warnings, and saved. The editor selects the first letter unless show:false.',
    input: {
      fontId,
      glyphs: z.array(z.object({
        char: z.string().describe("One character."),
        paths: z.union([z.string(), z.array(z.union([
          z.string(),
          z.object({ d: z.string(), kind: z.enum(["stroke", "fill"]).optional() }),
          z.object({ nodes: z.array(node).min(1).max(2000), closed: z.boolean().optional(), kind: z.enum(["stroke", "fill"]).optional() }),
        ])).max(200)]).optional(),
        lsb: z.number().optional(),
        rsb: z.number().optional(),
        cornerRadius: z.number().optional(),
      })).min(1).max(60),
      show: z.boolean().optional(),
    },
  });
  tool("reset_glyphs", {
    title: "Reset glyphs",
    description: 'Sets letters back to their built-in template ("template", default), clears them to an empty letter you can draw ("empty"), or removes them from the font ("remove"). One undo step.',
    input: { fontId, chars: charsIn, to: z.enum(["template", "empty", "remove"]).optional() },
    destructive: true,
  });
  tool("render_text", {
    title: "Render text",
    description: "A PNG of text set in the font, with its real spacing and kerning: what the exported font will look like. Text is NFC-normalized (e + combining acute shows é), and lines grow to fit tall accents. Use \\n for more lines. size is the em size in pixels (12–400, default 96); background dark (default) or paper; guides:true draws the metric lines.",
    input: { fontId, text: z.string().max(400).optional().describe("Defaults to the font's sample text."), size: z.number().optional(), background: z.enum(["dark", "paper"]).optional(), guides: z.boolean().optional() },
    readOnly: true,
  });
  tool("render_glyphs", {
    title: "Render glyphs",
    description: "A PNG of up to 24 letters, each in its advance box between the metric lines, with the skeleton (blue centre lines) and nodes drawn over the ink, so you can see how paths become letters. skeleton:false shows ink only.",
    input: { fontId, chars: charsIn, skeleton: z.boolean().optional(), background: z.enum(["dark", "paper"]).optional() },
    readOnly: true,
  });
  tool("get_kerning", {
    title: "Get kerning",
    description: 'For pairs like ["AV","To"]: the automatic kerning from the shapes, the hand adjustment and the total, in font units (negative pulls together). Pairs are kerned by base letter, so "Tö" uses the "To" class.',
    input: { fontId, pairs: z.union([z.array(z.string()), z.string()]) },
    readOnly: true,
  });
  tool("set_kerning", {
    title: "Set kerning",
    description: "Sets the automatic kerning strength (0 off, 1 default, up to 1.5) and/or hand adjustments per pair, added on top of the automatic value (-400–400; 0 removes the adjustment). One undo step.",
    input: { fontId, strength: z.number().optional(), adjustments: z.array(z.object({ pair: z.string(), value: z.number() })).optional() },
  });
  tool("check_font", {
    title: "Check font",
    description: "A quality report over every glyph the export will contain: how many have ink, missing characters, letters defined but empty, letters reaching far outside the metrics, lowercase drawn too tall, languages fully covered and those almost covered (with exactly what they lack), and kerning settings. Run it before export_font.",
    input: { fontId },
    readOnly: true,
  });
  tool("export_font", {
    title: "Export font",
    description:
      'Builds the font and returns it as an embedded file. format "otf" (default) is the installable OpenType font (CFF outlines with kerning); "woff2" is the same font compressed for the web, returned with its @font-face rule. family builds several styles from the same drawings in one .zip with a stylesheet: each weight changes the pen relative to the font\'s own weight class (stems follow real-family ratios, horizontal strokes stay thin enough to keep counters open; weights too heavy for the x-height are left out), italics slant the letters, a custom style name such as "Condensed" joins the family name, and names are style-linked (Regular/Italic/Bold/Bold Italic as one group, other weights as typographic family members). The user can also export from the editor.',
    input: {
      fontId,
      format: z.enum(["otf", "woff2"]).optional().describe('"otf" (default) or "woff2".'),
      family: z
        .object({
          weights: z.array(z.number().int()).describe("Weight classes to build: 100, 200, … 900 (400 Regular, 700 Bold)."),
          italic: z.boolean().optional().describe("Also build an italic of every weight."),
          slant: z.number().optional().describe("The italics' slant in degrees, 1–30. Defaults to the font's own slant if it leans, else 10."),
        })
        .optional()
        .describe("Build a family .zip instead of one font, in the chosen format."),
    },
    readOnly: true,
  });
  tool("list_versions", { title: "List versions", description: "Saved versions of the font, newest first: id, label, whether it was taken automatically, and when. Use an id with restore_version.", input: { fontId }, readOnly: true });
  tool("save_version", { title: "Save version", description: "Saves a named checkpoint of the font that the user can restore from History, e.g. \"Rounder bowls\" before a big change or when a stage is done. (Your first change to a font in a while already saves one from before it.)", input: { fontId, label: z.string().max(80).optional() } });
  tool("restore_version", { title: "Restore version", description: "Restores a saved version (see list_versions). The font first checkpoints itself, and undo brings back what was there.", input: { fontId, versionId: z.string() }, destructive: true });
  tool("undo", { title: "Undo", description: "Undoes the last steps, 1–50. With create open: the editor's history for the open font since it was opened, your changes and the user's in the order they were made. Without: your own changes made since, as long as the font wasn't changed elsewhere in between (otherwise use restore_version).", input: { fontId, steps: z.number().optional() } });
  tool("redo", { title: "Redo", description: "Redoes steps taken back with undo (1–50), as long as nothing new was changed since.", input: { fontId, steps: z.number().optional() } });
  tool("show", {
    title: "Show in editor",
    description: "Moves the user's editor to a view (design: pen and metrics; glyphs: one letter's points; write: drawing by hand; test: type and kerning) and/or selects a letter, so they can follow what you're doing. Without create open there's nothing to move: it says so, and a fontId makes that font the one later calls use.",
    input: { fontId, view: z.enum(["design", "glyphs", "write", "test"]).optional(), char: z.string().optional() },
  });

  return server;
}

/** One MCP request (stateless Streamable HTTP; JSON responses). */
export async function handleMcp(request: Request, props: McpProps, live: DurableObjectStub<LiveLink>, origin: string, track?: Track): Promise<Response> {
  const server = buildServer(props, live, origin, track);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(request);
}
