import { PRESETS } from "../../src/constants/defaults";
import { compileGlyph, textPreview } from "../../src/lib/glyphs/compile";
import { newDoc, payloadOf } from "../../src/lib/font/doc";
import { buildFont } from "../../src/lib/export/otf";

const operations = ["compile", "textPreview", "payloadOf", "buildFont"] as const;
const encoder = new TextEncoder();
const median = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
const time = (run: () => unknown) => {
  const start = performance.now();
  run();
  return performance.now() - start;
};

if (process.argv[2] === "--sample") {
  const [, , , presetName, operation] = process.argv;
  const preset = PRESETS.find((p) => p.name === presetName);
  if (!preset) throw new Error("Unknown preset: " + presetName);
  const doc = newDoc("Handgloves", "template");
  doc.params = { ...doc.params, ...preset.params };
  const chars = Object.keys(doc.glyphs);
  const runs = {
    compile: () => chars.forEach((c) => compileGlyph(doc, c)),
    textPreview: () => textPreview(doc, doc.sample),
    payloadOf: () => payloadOf(doc),
    buildFont: () => buildFont(doc),
  };
  const run = runs[operation as keyof typeof runs];
  const cold = time(run);
  const warm = median(Array.from({ length: 11 }, () => time(run)));
  const payload = payloadOf(doc);
  const bytes = encoder.encode(JSON.stringify(payload)).length;
  console.log(JSON.stringify({ cold, warm, bytes }));
} else {
  const rows = [];
  for (const preset of PRESETS) {
    for (const operation of operations) {
      // Each cold sample runs with a fresh module cache. Startup is excluded.
      const samples = Array.from({ length: 5 }, () => {
        const child = Bun.spawnSync([process.execPath, import.meta.path, "--sample", preset.name, operation]);
        if (child.exitCode) throw new Error(child.stderr.toString());
        return JSON.parse(child.stdout.toString()) as { cold: number; warm: number; bytes: number };
      });
      rows.push({
        preset: preset.name,
        operation,
        "cold ms": median(samples.map((s) => s.cold)).toFixed(2),
        "warm ms": median(samples.map((s) => s.warm)).toFixed(3),
        "payload bytes": samples[0].bytes,
      });
    }
  }
  console.table(rows);
}
