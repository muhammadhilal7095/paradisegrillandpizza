import type { IncomingMessage, ServerResponse } from "node:http";

export function readSeo(): Record<string, any>;
export function redirectFor(path: string, seo: Record<string, any>): [string, number] | null;
export function robotsTxt(seo: Record<string, any>): string;
export function createSeoApi(config: {
  password?: string;
  posBase?: string;
}): (req: IncomingMessage, res: ServerResponse, next?: () => void) => Promise<void>;
