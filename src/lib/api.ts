import type { FontDoc, FontMetadata, FontRecord, FontSummary, VersionSummary } from "../types/font";

let onSignedOut: () => void = () => {};
export const setOnSignedOut = (fn: () => void) => (onSignedOut = fn);

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** The account this tab works for; the server refuses requests if the browser's sign-in has become someone else's. */
let requestAccount: string | null = null;
export function setRequestAccount(id: string | null) {
  if (id !== requestAccount) forgetPrefetchedFonts();
  requestAccount = id;
}

async function request<T>(path: string, method = "GET", data?: unknown): Promise<T> {
  const body = JSON.stringify(data);
  let res: Response;
  try {
    res = await fetch("/api" + path, {
      method,
      body,
      headers: { "content-type": "application/json", ...(requestAccount ? { "x-create-account": requestAccount } : {}) },
    });
  } catch {
    // only font saves are kept on this device to send later
    throw new ApiError(0, method === "PUT" && path.startsWith("/fonts/")
      ? "You're offline. Changes stay on this device until the connection is back."
      : "You're offline. Connect to the internet and try again.");
  }
  if (!res.ok) {
    if (res.status === 401) {
      forgetPrefetchedFonts();
      onSignedOut();
    }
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

export interface SavePayload extends FontMetadata {
  name: string;
  doc: FontDoc;
  baseUpdatedAt?: number;
}

// a font fetched on hover in the library, picked up by the click that follows
const prefetched = new Map<string, { expiresAt: number; font: Promise<FontRecord> }>();
/** fonts fetched on hover belong to whoever was signed in; drop them whenever that changes */
export const forgetPrefetchedFonts = () => prefetched.clear();
const PREFETCH_FRESH_MS = 10_000;

function getFont(id: string) {
  return request<FontRecord>(`/fonts/${id}`);
}

export const api = {
  prefetchFont: (id: string) => {
    const now = Date.now();
    for (const [key, entry] of prefetched) {
      if (entry.expiresAt <= now) prefetched.delete(key);
    }
    if (prefetched.has(id)) return;
    const entry = { expiresAt: now + PREFETCH_FRESH_MS, font: getFont(id) };
    prefetched.set(id, entry);
    void entry.font.catch(() => {
      if (prefetched.get(id) === entry) prefetched.delete(id);
    });
  },
  /** opening a font may use the copy fetched on hover; everything else always asks the server */
  openFont: (id: string) => {
    const hit = prefetched.get(id);
    prefetched.delete(id);
    return hit && Date.now() < hit.expiresAt ? hit.font : getFont(id);
  },
  listFonts: () => request<FontSummary[]>("/fonts"),
  createFont: (p: SavePayload) => request<FontSummary>("/fonts", "POST", p),
  getFont,
  saveFont: (id: string, p: SavePayload) => request<{ ok: true; updatedAt: number }>(`/fonts/${id}`, "PUT", p),
  deleteFont: (id: string) => request<{ ok: true }>(`/fonts/${id}`, "DELETE"),
  listVersions: (id: string) => request<VersionSummary[]>(`/fonts/${id}/versions`),
  createVersion: (id: string, p: SavePayload & { label: string; auto?: boolean }) =>
    request<VersionSummary>(`/fonts/${id}/versions`, "POST", p),
  getVersion: (vid: string) => request<VersionSummary & { doc: FontDoc }>(`/versions/${vid}`),
  renameVersion: (vid: string, label: string) => request<{ ok: true }>(`/versions/${vid}`, "PATCH", { label }),
  deleteVersion: (vid: string) => request<{ ok: true }>(`/versions/${vid}`, "DELETE"),
  listConnections: () => request<Connection[]>("/connections"),
  disconnect: (id: string) => request<{ ok: true }>(`/connections/${encodeURIComponent(id)}`, "DELETE"),
};

/** An app (an AI agent's MCP client) the user allowed to work on their fonts. */
export interface Connection { id: string; name: string; site: string | null; staysConnected: boolean; connectedAt: number }
