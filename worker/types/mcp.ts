
export interface McpProps {
  userId: string;
  email: string;
  /** the app's registered name, for analytics (grants from before it was kept lack it) */
  client?: string;
}

export type Track = (event: string, properties: Record<string, unknown>) => void;
