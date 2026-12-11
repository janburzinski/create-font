import { newDoc } from "../../src/lib/font/doc";
import { buildFont } from "../../src/lib/export/otf";
import { parse } from "opentype.js";
import { PRESETS } from "../../src/constants/defaults";

const out = "/private/var/folders/b2/sk0c065j5kzg4n9k5fqwsktw0000gn/T/opencode/";
for (const preset of ["Geometric", "Broad nib", "Black"]) {
  const doc = newDoc("Create " + preset, "template");
  Object.assign(doc.params, PRESETS.find((p) => p.name === preset)!.params);
  const buf = buildFont(doc);
  const font = parse(buf) as any;
  const file = out + preset.replace(" ", "") + ".otf";
  await Bun.write(file, new Uint8Array(buf));
  const g = font.charToGlyph("ä");
  console.log(preset, "bytes", buf.byteLength, "glyphs", font.numGlyphs, "family", font.names.fontFamily?.en, "ä advance", g.advanceWidth, "cmds", g.path.commands.length);
}
