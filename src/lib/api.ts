import type { FontDoc, FontRecord, FontSummary, VersionSummary } from "../types/font";

const KEY_STORAGE = "create:key";

function makeKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const abc = "abcdefghijklmnopqrstuvwxyz0123456789";
  return [...bytes].map((b) => abc[b % abc.length]).join("");
}

export function getKey(): string {
  let key = localStorage.getItem(KEY_STORAGE);
  if (!key) {
    // carry over a library key from before the rename
    key = localStorage.getItem("inkform:key");
    if (key) localStorage.removeItem("inkform:key");
  }
  if (!key || !/^[a-z0-9]{24,64}$/.test(key)) key = makeKey();
  localStorage.setItem(KEY_STORAGE, key);
  return key;
}

export function setKey(key: string): boolean {
  const clean = key.trim().toLowerCase();
  if (!/^[a-z0-9]{24,64}$/.test(clean)) return false;
  localStorage.setItem(KEY_STORAGE, clean);
  return true;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api" + path, {
      ...init,
      headers: { "content-type": "application/json", "x-create-key": getKey(), ...(init.headers ?? {}) },
    });
  } catch {
    throw new ApiError(0, "You're offline. Changes stay on this device until the connection is back.");
  }
  if (!res.ok) {
    let msg = res.statusText;
    try {
      msg = ((await res.json()) as { error?: string }).error ?? msg;
    } catch {
      /* not json */
    }
    throw new ApiError(res.status, msg);
  }
  return (await res.json()) as T;
}

export interface SavePayload {
  name: string;
  doc: FontDoc;
  preview: string | null;
  glyphCount: number;
}

export const api = {
  listFonts: () => request<FontSummary[]>("/fonts"),
  createFont: (p: SavePayload) => request<FontSummary>("/fonts", { method: "POST", body: JSON.stringify(p) }),
  getFont: (id: string) => request<FontRecord>(`/fonts/${id}`),
  saveFont: (id: string, p: SavePayload) => request<{ ok: true; updatedAt: number }>(`/fonts/${id}`, { method: "PUT", body: JSON.stringify(p) }),
  deleteFont: (id: string) => request<{ ok: true }>(`/fonts/${id}`, { method: "DELETE" }),
  listVersions: (id: string) => request<VersionSummary[]>(`/fonts/${id}/versions`),
  createVersion: (id: string, p: SavePayload & { label: string; auto?: boolean }) =>
    request<VersionSummary>(`/fonts/${id}/versions`, { method: "POST", body: JSON.stringify(p) }),
  getVersion: (vid: string) => request<VersionSummary & { doc: FontDoc }>(`/versions/${vid}`),
  renameVersion: (vid: string, label: string) => request<{ ok: true }>(`/versions/${vid}`, { method: "PATCH", body: JSON.stringify({ label }) }),
  deleteVersion: (vid: string) => request<{ ok: true }>(`/versions/${vid}`, { method: "DELETE" }),
};
