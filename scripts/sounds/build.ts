/**
 * Cuts and cleans the raw recordings into public/sounds/<candidate>-<n>.mp3.
 *
 *   sh scripts/sounds/fetch.sh     # once: downloads the CC0 sources into scripts/sounds/raw (gitignored)
 *   bun scripts/sounds/build.ts    # writes public/sounds
 *
 * Each cut: denoise (pencil takes only), high-pass the rumble, low-pass the hiss, line the transient
 * up 3 ms into the file (so every sound answers at once), fade in 2 ms and out over the tail, then
 * level every file to the same attack loudness (loudest 20 ms at -14 dBFS RMS, peaks under -1 dBFS)
 * so the app sets the mix, not the recordings.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { SOUND_CANDIDATES } from "../../src/constants/sounds";

const ROOT = join(import.meta.dir, "..", "..");
const RAW = join(import.meta.dir, "raw");
const OUT = join(ROOT, "public", "sounds");
const SR = 48000;
const TARGET_RMS = -14;
const CEILING = -1;

function ffmpeg(args: string[], input?: Buffer): Buffer {
  const r = spawnSync("ffmpeg", ["-v", "error", ...args], { input, maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(`ffmpeg ${args.join(" ")}\n${r.stderr}`);
  return r.stdout;
}

const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-9));

function levels(pcm: Float32Array) {
  let peak = 0;
  for (const s of pcm) peak = Math.max(peak, Math.abs(s));
  const win = Math.round(SR * 0.02);
  let sum = 0;
  let best = 0;
  for (let i = 0; i < pcm.length; i++) {
    sum += pcm[i] * pcm[i];
    if (i >= win) sum -= pcm[i - win] * pcm[i - win];
    best = Math.max(best, sum / Math.min(i + 1, win));
  }
  return { peak: db(peak), rms: db(Math.sqrt(best)) };
}

/** Start 3 ms before the first sound above -24 dB of the peak, keep `dur`, fade in 2 ms and out over `tail`. */
function shape(x: Float32Array, dur: number, tail: number) {
  let peak = 0;
  for (const s of x) peak = Math.max(peak, Math.abs(s));
  let onset = 0;
  while (onset < x.length && Math.abs(x[onset]) < peak * 0.06) onset++;
  const start = Math.max(0, onset - Math.round(SR * 0.003));
  const out = x.slice(start, start + Math.round(SR * dur));
  const fadeIn = Math.min(Math.round(SR * 0.002), onset - start || 1);
  for (let i = 0; i < fadeIn; i++) out[i] *= i / fadeIn;
  const t0 = out.length - Math.round(SR * tail);
  for (let i = Math.max(0, t0); i < out.length; i++) out[i] *= (1 - (i - t0) / (out.length - t0)) ** 3;
  return out;
}

mkdirSync(OUT, { recursive: true });
for (const f of readdirSync(OUT)) if (f.endsWith(".mp3")) rmSync(join(OUT, f));

let total = 0;
for (const c of SOUND_CANDIDATES) {
  const p = c.process;
  c.cuts.forEach((cut, i) => {
    const margin = 0.06;
    const from = Math.max(0, cut.at - 0.01);
    const chain = [
      p.denoise ? "afftdn=nr=18:nf=-48:tn=1" : null,
      `atrim=start=${from}:duration=${cut.dur + margin + (cut.at - from)}`,
      "asetpts=PTS-STARTPTS",
      `highpass=f=${p.hp ?? 120}:p=2`,
      `lowpass=f=${p.lp ?? 10000}:p=2`,
    ].filter(Boolean).join(",");
    const raw = ffmpeg(["-i", join(RAW, cut.file), "-af", chain, "-ac", "1", "-ar", String(SR), "-f", "f32le", "-"]);
    const pcm = shape(new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4), cut.dur, Math.min(p.tail ?? cut.dur * 0.45, cut.dur - 0.006));
    const { peak, rms } = levels(pcm);
    const gain = Math.min(TARGET_RMS - rms, CEILING - peak);
    const file = join(OUT, `${c.id}-${i + 1}.mp3`);
    ffmpeg(["-y", "-f", "f32le", "-ar", String(SR), "-ac", "1", "-i", "-", "-af", `volume=${gain.toFixed(2)}dB`, "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "64k", "-map_metadata", "-1", "-id3v2_version", "0", "-write_xing", "1", "-f", "mp3", file], Buffer.from(pcm.buffer));
    const size = statSync(file).size;
    total += size;
    console.log(`${c.id}-${i + 1}.mp3`.padEnd(28), `${(size / 1024).toFixed(1)} KB`.padStart(8), `gain ${gain.toFixed(1)} dB`);
  });
}
console.log(`total ${(total / 1024).toFixed(1)} KB`);