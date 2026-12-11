import type { FontDoc, FontMetadata } from "./font";

export interface SavePayload extends FontMetadata {
  name: string;
  doc: FontDoc;
  baseUpdatedAt?: number;
}

/** An app (an AI agent's MCP client) the user allowed to work on their fonts. */
export interface Connection { id: string; name: string; site: string | null; staysConnected: boolean; connectedAt: number }
