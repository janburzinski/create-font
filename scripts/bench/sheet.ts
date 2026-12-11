import { newDoc } from "../../src/lib/font/doc";
import { contoursToD, layoutText } from "../../src/lib/glyphs/compile";
import { PRESETS } from "../../src/constants/defaults";

const lines = ["ABCDEFGHIJKLM", "NOPQRSTUVWXYZ", "abcdefghijklm", "nopqrstuvwxyz", "0123456789 ÄÖÜäöüß", ".,:;!?'\"-–()[]/\\&#%+=*_<>@$€"];
const which = process.argv[2] ?? "default";
const doc = newDoc("T", "template");
const pr = PRESETS.find((p) => p.name === which);
if (pr) Object.assign(doc.params, pr.params);
let y = 0;
let body = "";
let maxW = 0;
for (const line of lines) {
  const { items, width } = layoutText(doc, line);
  maxW = Math.max(maxW, width);
  y += 1100;
  for (const it of items) {
    if (it.glyph) body += `<path d="${contoursToD(it.glyph.contours, it.x + it.glyph.dx, 0)}" transform="translate(0 ${y})" fill="#111" fill-rule="nonzero"/>`;
    body += `<line x1="${it.x}" x2="${it.x}" y1="${y - 900}" y2="${y + 300}" stroke="#f54e00" stroke-width="2" opacity=".4"/>`;
  }
  body += `<line x1="0" x2="${width}" y1="${y}" y2="${y}" stroke="#36c" stroke-width="2"/>`;
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-100 0 ${maxW + 200} ${y + 400}" width="${(maxW + 200) / 8}" height="${(y + 400) / 8}"><rect x="-100" width="100%" height="100%" fill="#fff"/>${body}</svg>`;
await Bun.write(`/private/var/folders/b2/sk0c065j5kzg4n9k5fqwsktw0000gn/T/opencode/sheet-${which}.svg`, svg);
console.log("ok");
