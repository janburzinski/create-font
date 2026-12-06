/**
 * Downloads the CC0 source recordings into scripts/sounds/raw (gitignored), then run build.ts.
 *
 *   bun scripts/sounds/fetch.ts
 *
 * Freesound: the public high-quality previews (128 kbps MP3), enough for cuts this short; signed-in
 * users can swap in the original files under the same names. Kenney: the full packs, unzipped.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SOUND_CANDIDATES } from "../../src/constants/sounds";

const RAW = join(import.meta.dir, "raw");
const UA = { "User-Agent": "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/130 Safari/537.36" };

/** Freesound sound id → its preview path on cdn.freesound.org/previews/. */
const FREESOUND: Record<number, string> = {
  63535: "63/63535_398161-hq.mp3",
  66397: "66/66397_711997-hq.mp3",
  96132: "96/96132_1554918-hq.mp3",
  117280: "117/117280_1440889-hq.mp3",
  147285: "147/147285_2627742-hq.mp3",
  176918: "176/176918_2103700-hq.mp3",
  211247: "211/211247_1506161-hq.mp3",
  215162: "215/215162_4027196-hq.mp3",
  257518: "257/257518_114036-hq.mp3",
  257958: "257/257958_3025911-hq.mp3",
  268108: "268/268108_2514850-hq.mp3",
  275802: "275/275802_2129403-hq.mp3",
  321137: "321/321137_2816253-hq.mp3",
  368680: "368/368680_6142149-hq.mp3",
  394795: "394/394795_6887623-hq.mp3",
  397548: "397/397548_6142149-hq.mp3",
  399443: "399/399443_2955613-hq.mp3",
  423512: "423/423512_8326967-hq.mp3",
  427389: "427/427389_8617763-hq.mp3",
  428338: "428/428338_8617763-hq.mp3",
  431492: "431/431492_7655947-hq.mp3",
  548156: "548/548156_9630213-hq.mp3",
  570754: "570/570754_12873144-hq.mp3",
  683099: "683/683099_6253486-hq.mp3",
};

const files = new Set(SOUND_CANDIDATES.flatMap((c) => c.cuts.map((cut) => cut.file)));
const packs = new Set([...files].filter((f) => f.startsWith("kenney/")).map((f) => f.split("/")[1]));

mkdirSync(join(RAW, "freesound"), { recursive: true });
mkdirSync(join(RAW, "kenney"), { recursive: true });

for (const f of files) {
  if (!f.startsWith("freesound/") || existsSync(join(RAW, f))) continue;
  const id = Number(f.match(/(\d+)/)![1]);
  const res = await fetch(`https://cdn.freesound.org/previews/${FREESOUND[id]}`, { headers: UA });
  if (!res.ok) throw new Error(`freesound ${id}: ${res.status}`);
  writeFileSync(join(RAW, f), Buffer.from(await res.arrayBuffer()));
  console.log("fetched", f);
}

for (const pack of packs) {
  if (existsSync(join(RAW, "kenney", pack))) continue;
  // the download button asks for a short-lived signed link
  const id = Buffer.from(`assets/${pack}`).toString("hex");
  const { url } = (await (await fetch(`https://kenney.nl/download-link/${id}`, { headers: { ...UA, Referer: `https://kenney.nl/assets/${pack}` } })).json()) as { url?: string };
  if (!url) throw new Error(`kenney ${pack}: no download link`);
  const zip = join(RAW, "kenney", `${pack}.zip`);
  writeFileSync(zip, Buffer.from(await (await fetch(url, { headers: UA })).arrayBuffer()));
  spawnSync("unzip", ["-oq", zip, "-d", join(RAW, "kenney", pack)], { stdio: "inherit" });
  console.log("fetched kenney", pack);
}
