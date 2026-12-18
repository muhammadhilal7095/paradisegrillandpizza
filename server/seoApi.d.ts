import type { IncomingMessage, ServerResponse } from "node:http";

export const SITEMAP_PAGES: string[];
export function sanitiseSeo(input: Record<string, unknown>): Record<string, unknown>;
export function createSeoApi(config: {
  password?: string;
  posBase?: string;
}): (req: IncomingMessage, res: ServerResponse, next?: () => void) => Promise<void>;
