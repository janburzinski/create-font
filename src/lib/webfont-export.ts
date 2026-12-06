import type { FontDoc } from "../types/font";
import type { ExportRequest, ExportResponse } from "../types/export-worker";
import { track } from "./analytics";
import { buildFiles, familyFileName, familyMembers, fontFaceCss, type BuiltFont, type FamilyOptions, type FontFormat } from "./webfont";
import { zip, type ZipEntry } from "./zip";

/** Builds fonts off the main thread, a few at a time; falls back to this thread if workers fail. */
export class ExportPool {
  private workers: Worker[] = [];
  private idle: Worker[] = [];
  private waiting: { resolve: (w: Worker) => void; reject: (error: Error) => void }[] = [];
  /** every request waiting on a worker's answer, by its reject */
  private pending = new Set<(error: Error) => void>();
  private broken = false;
  private closed = false;
  private nextId = 0;

  constructor(private size: number, private createWorker: () => Worker = () => new Worker(new URL("./export.worker.ts", import.meta.url), { type: "module" })) {}

  async build(doc: FontDoc, formats: FontFormat[]): Promise<BuiltFont> {
    if (this.closed) throw cancelled();
    if (!this.broken) {
      try {
        return await this.inWorker(doc, formats);
      } catch (error) {
        if (error instanceof BuildError || this.closed) throw error;
        // a worker that can't run takes the others down; everything still waiting builds here instead
        this.break();
      }
    }
    // give the page a frame before each build here
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (this.closed) throw cancelled();
    return buildFiles(doc, formats);
  }

  private acquire(): Promise<Worker> {
    const free = this.idle.pop();
    if (free) return Promise.resolve(free);
    if (this.workers.length < this.size) {
      const w = this.createWorker();
      this.workers.push(w);
      return Promise.resolve(w);
    }
    return new Promise((resolve, reject) => this.waiting.push({ resolve, reject }));
  }

  private release(w: Worker) {
    if (this.broken || this.closed || !this.workers.includes(w)) return;
    const next = this.waiting.shift();
    if (next) next.resolve(w);
    else this.idle.push(w);
  }

  private async inWorker(doc: FontDoc, formats: FontFormat[]): Promise<BuiltFont> {
    const w = await this.acquire();
    const id = this.nextId++;
    try {
      return await new Promise<BuiltFont>((resolve, reject) => {
        const done = () => { this.pending.delete(reject); w.removeEventListener("message", onMessage); w.removeEventListener("error", onError); w.removeEventListener("messageerror", onError); };
        const onMessage = ({ data }: MessageEvent<ExportResponse>) => {
          if (data.id !== id) return;
          done();
          if ("error" in data) reject(new BuildError(data.error));
          else resolve(data.font);
        };
        const onError = (event: Event) => { done(); reject(new Error(event instanceof ErrorEvent && event.message ? event.message : "The export worker failed")); };
        this.pending.add(reject);
        w.addEventListener("message", onMessage);
        w.addEventListener("error", onError);
        w.addEventListener("messageerror", onError);
        w.postMessage({ id, doc, formats } satisfies ExportRequest);
      });
    } finally {
      this.release(w);
    }
  }

  /** Stops the workers; requests still out settle with `error` (and fall back, or end as cancelled). */
  private stop(error: () => Error) {
    for (const w of this.workers) w.terminate();
    this.workers = [];
    this.idle = [];
    const pending = [...this.pending], waiting = this.waiting;
    this.pending.clear();
    this.waiting = [];
    for (const reject of pending) reject(error());
    for (const { reject } of waiting) reject(error());
  }

  private break() {
    if (this.broken) return;
    this.broken = true;
    this.stop(() => new Error("The export workers stopped"));
  }

  close() {
    this.closed = true;
    this.stop(cancelled);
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

/** Every style of the family in the chosen formats, plus a stylesheet, in one zip. `createWorker` is for tests. */
export async function buildFamilyZip(doc: FontDoc, options: FamilyExport, onProgress?: (p: FamilyProgress) => void, signal?: AbortSignal, createWorker?: () => Worker): Promise<{ name: string; data: Uint8Array; fonts: BuiltFont[] }> {
  const members = familyMembers(doc, options);
  if (!members.length) throw new Error("Choose at least one weight");
  if (!options.formats.length) throw new Error("Choose at least one font format");
  if (signal?.aborted) throw cancelled();
  const pool = new ExportPool(poolSize(), createWorker);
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