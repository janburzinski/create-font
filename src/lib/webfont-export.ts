import type { FontDoc } from "../types/font";
import type { ExportRequest, ExportResponse } from "../types/export-worker";
import { track } from "./analytics";
import { buildFiles, familyFileName, familyMembers, fontFaceCss, type BuiltFont, type FamilyOptions, type FontFormat } from "./webfont";
import { zip, type ZipEntry } from "./zip";

/** Builds fonts off the main thread, a few at a time; falls back to this thread if workers fail. */
class ExportPool {
  private workers: Worker[] = [];
  private broken = false;
  private closed = false;
  private nextId = 0;
  private pending = new Set<(error: Error) => void>();

  constructor(private size: number) {}

  async build(doc: FontDoc, formats: FontFormat[]): Promise<BuiltFont> {
    if (!this.broken) {
      try {
        return await this.inWorker(doc, formats);
      } catch (error) {
        if (error instanceof BuildError || this.closed) throw error;
        this.broken = true;
        for (const w of this.workers) w.terminate();
        this.workers = [];
      }
    }
    // give the page a frame before building here
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (this.closed) throw cancelled();
    return buildFiles(doc, formats);
  }

  private idle: Worker[] = [];
  private waiting: ((w: Worker) => void)[] = [];

  private acquire(): Promise<Worker> {
    const free = this.idle.pop();
    if (free) return Promise.resolve(free);
    if (this.workers.length < this.size) {
      const w = new Worker(new URL("./export.worker.ts", import.meta.url), { type: "module" });
      this.workers.push(w);
      return Promise.resolve(w);
    }
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  private release(w: Worker) {
    const next = this.waiting.shift();
    if (next) next(w);
    else this.idle.push(w);
  }

  private async inWorker(doc: FontDoc, formats: FontFormat[]): Promise<BuiltFont> {
    const w = await this.acquire();
    const id = this.nextId++;
    try {
      return await new Promise<BuiltFont>((resolve, reject) => {
        const done = () => { this.pending.delete(reject); w.removeEventListener("message", onMessage); w.removeEventListener("error", onError); w.removeEventListener("messageerror", onError); };
        this.pending.add(reject);
        const onMessage = ({ data }: MessageEvent<ExportResponse>) => {
          if (data.id !== id) return;
          done();
          if ("error" in data) reject(new BuildError(data.error));
          else resolve(data.font);
        };
        const onError = (event: Event) => { done(); reject(new Error(event instanceof ErrorEvent ? event.message : "The export worker failed")); };
        w.addEventListener("message", onMessage);
        w.addEventListener("error", onError);
        w.addEventListener("messageerror", onError);
        w.postMessage({ id, doc, formats } satisfies ExportRequest);
      });
    } finally {
      this.release(w);
    }
  }

  close() {
    this.closed = true;
    for (const w of this.workers) w.terminate();
    this.workers = [];
    this.idle = [];
    for (const reject of this.pending) reject(cancelled());
    this.pending.clear();
  }
}

class BuildError extends Error {}
const cancelled = () => new DOMException("Export cancelled", "AbortError");

const poolSize = () => Math.max(1, Math.min(3, (globalThis.navigator?.hardwareConcurrency ?? 2) - 1));

/** A font and its @font-face rule. */
export async function buildWebFont(doc: FontDoc): Promise<BuiltFont & { css: string }> {
  const pool = new ExportPool(1);
  try {
    const font = await pool.build(doc, ["otf", "woff2"]);
    return { ...font, css: fontFaceCss([font], ["woff2"]) };
  } finally {
    pool.close();
  }
}

export function download(data: Uint8Array | string, name: string, type: string) {
  const blob = new Blob([data as BlobPart], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/** Downloads the font as WOFF2, for the web. */
export async function downloadWebFont(doc: FontDoc) {
  const font = await buildWebFont(doc);
  download(font.woff2!, `${font.base}.woff2`, "font/woff2");
  track("webfont_exported", { kb: Math.round(font.woff2!.length / 1024), otf_kb: Math.round(font.otf!.length / 1024) });
  return font;
}

export interface FamilyExport extends FamilyOptions {
  formats: FontFormat[];
  css: boolean;
}

export interface FamilyProgress {
  done: number;
  total: number;
  /** the style just started, e.g. "Bold Italic" */
  style: string;
}

/** Every style of the family in the chosen formats, plus a stylesheet, in one zip. */
export async function buildFamilyZip(doc: FontDoc, options: FamilyExport, onProgress?: (p: FamilyProgress) => void, signal?: AbortSignal): Promise<{ name: string; data: Uint8Array; fonts: BuiltFont[] }> {
  const members = familyMembers(doc, options);
  if (!members.length) throw new Error("Choose at least one weight");
  if (!options.formats.length) throw new Error("Choose at least one font format");
  if (signal?.aborted) throw cancelled();
  const pool = new ExportPool(poolSize());
  const stop = () => pool.close();
  signal?.addEventListener("abort", stop);
  const fonts: BuiltFont[] = new Array(members.length);
  let done = 0;
  try {
    await Promise.all(members.map(async (member, i) => {
      const font = await pool.build(member, options.formats);
      fonts[i] = font;
      done++;
      onProgress?.({ done, total: members.length, style: font.names.style });
    }));
  } finally {
    signal?.removeEventListener("abort", stop);
    pool.close();
  }
  const entries: ZipEntry[] = [];
  for (const format of options.formats) for (const f of fonts) entries.push({ name: `${f.base}.${format}`, data: f[format]! });
  const family = familyFileName(doc);
  if (options.css) entries.push({ name: `${family}.css`, data: new TextEncoder().encode(fontFaceCss(fonts, options.formats)) });
  return { name: `${family}.zip`, data: await zip(entries), fonts };
}

export async function downloadFamily(doc: FontDoc, options: FamilyExport, onProgress?: (p: FamilyProgress) => void, signal?: AbortSignal) {
  const result = await buildFamilyZip(doc, options, onProgress, signal);
  download(result.data, result.name, "application/zip");
  track("family_exported", { styles: result.fonts.length, formats: options.formats.join(","), css: options.css, kb: Math.round(result.data.length / 1024) });
  return result;
}