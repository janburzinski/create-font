
/** What a tool sends back: data for the agent, and optionally pictures or files. */
export interface OpResult {
  summary?: string;
  data?: unknown;
  images?: { data: string; mimeType: string }[];
  files?: { name: string; mimeType: string; data: string }[];
}
