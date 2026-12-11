import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { CHARSET } from "../../src/constants/charset";
import { PRESETS } from "../../src/constants/defaults";
import { compileGlyph } from "../../src/lib/glyphs/compile";
import { newDoc, payloadOf } from "../../src/lib/font/doc";
import { buildFont } from "../../src/lib/export/otf";
import { prepareFont } from "../../src/lib/export/prepare-font";

const [mode, directory] = process.argv.slice(2);
if ((mode !== "record" && mode !== "compare") || !directory) {
  throw new Error("Usage: bun scripts/e2e/editor-golden.ts record|compare <fixture directory>");
}
await mkdir(directory, { recursive: true });

async function fixture(name: string, value: Uint8Array | string) {
  const path = join(directory, name);
  if (mode === "record") await Bun.write(path, value);
  else if (!(await readFile(path)).equals(Buffer.from(value))) {
    throw new Error(`Fixture differs: ${name}`);
  }
}

// opentype.js writes current wall time into the head table. Freeze only the
// fixture clock so a byte difference always reflects an encoding change.
const SystemDate = Date;
globalThis.Date = class extends SystemDate {
  constructor() { super("2026-01-01T00:00:00Z"); }
  static now() { return 1767225600000; }
} as DateConstructor;
try {
  for (const [index, preset] of PRESETS.entries()) {
    const doc = newDoc(`Create ${preset.name}`, "template");
    Object.assign(doc.params, preset.params);
    const chars = [...new Set([...CHARSET, ...Object.keys(doc.glyphs), " "])];
    const glyphs = chars.map((char) => {
      const glyph = compileGlyph(doc, char);
      if (!glyph) return [char, null];
      // Template path IDs are generated randomly on each fresh compilation.
      const skeleton = glyph.skeleton.map(({ id, ...path }) => ({ ...path, mark: id.startsWith("mark") ? id : null }));
      return [char, { ...glyph, skeleton }];
    });
    const { preview, glyphCount } = payloadOf(doc);
    await fixture(`${index}.json`, JSON.stringify({ glyphs, preview, glyphCount }));
    await fixture(`${index}.otf`, new Uint8Array(buildFont(doc)));
    const prepared = prepareFont({ doc, family: "Editor Golden" });
    await fixture(`${index}.worker.otf`, new Uint8Array(prepared.buffer));
    if (prepared.metadata.preview !== preview || prepared.metadata.glyphCount !== glyphCount) {
      throw new Error(`Prepared font metadata differs: ${preset.name}`);
    }
    console.log(`${mode}: ${preset.name} (${chars.length} glyphs)`);
  }
} finally {
  globalThis.Date = SystemDate;
}
