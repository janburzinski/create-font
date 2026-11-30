import type { FontDoc, FontRecord, FontSummary, VersionSummary } from "../types/font";

let onSignedOut: () => void = () => {};
export const setOnSignedOut = (fn: () => void) => (onSignedOut = fn);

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
      headers: { "content-type": "application/json", ...(init.headers ?? {}) },
    });
  } catch {
    throw new ApiError(0, "You're offline. Changes stay on this device until the connection is back.");
  }
  if (!res.ok) {
    if (res.status === 401) onSignedOut();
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
  baseUpdatedAt?: number;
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
