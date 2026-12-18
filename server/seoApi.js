// @ts-check
/**
 * SEO settings API for the admin portal (/admin). Node version for development and the Node server;
 * the live site uses the PHP twin in public/seo-api/index.php. Keep the two in step.
 *
 *   GET  /seo-api/data     → the saved SEO settings (public: the website reads them)
 *   POST /seo-api/login    { password } → { token }
 *   GET  /seo-api/check    (token) → { ok, storage }
 *   POST /seo-api/save     (token) settings → { ok, updatedAt }
 *   GET  /seo-api/sitemap  → sitemap.xml (pages plus every menu category)
 *
 * The admin password comes from SEO_ADMIN_PASSWORD (server-only env var). Settings are saved to
 * data/seo.json (git-ignored).
 */

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FILE = join(ROOT, "data", "seo.json");
const SITE = "https://paradisegap.co.uk";
const TOKEN_HOURS = 12;

/** Public pages for the sitemap; private ones (cart, checkout, account…) are left out. */
export const SITEMAP_PAGES = ["/", "/menu", "/offers", "/gallery", "/about", "/contact", "/privacy", "/terms", "/return", "/refund"];

/** @typedef {Record<string, any>} Raw */

const clean = (/** @type {unknown} */ v, /** @type {number} */ max) =>
  typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) : "";

/**
 * Keeps only known fields, within length limits. Same rules as the PHP version.
 * @param {Raw} input
 */
export function sanitiseSeo(input) {
  const d = input && typeof input === "object" ? input : {};
  const site = {};
  const s = d.site && typeof d.site === "object" ? d.site : {};
  const ts = clean(s.titleSuffix, 60), dd = clean(s.defaultDescription, 300), og = clean(s.ogImage, 300);
  if (ts) site.titleSuffix = ts;
  if (dd) site.defaultDescription = dd;
  if (og && /^(\/|https:\/\/)/.test(og)) site.ogImage = og;

  /** @param {unknown} obj @param {RegExp} keyRe @param {number} maxKeys @param {(e: Raw) => Raw} pick */
  const map = (obj, keyRe, maxKeys, pick) => {
    /** @type {Raw} */
    const out = {};
    if (!obj || typeof obj !== "object") return out;
    for (const [k, v] of Object.entries(obj).slice(0, maxKeys)) {
      if (!keyRe.test(k) || !v || typeof v !== "object") continue;
      const e = pick(v);
      if (Object.keys(e).length) out[k] = e;
    }
    return out;
  };
  /** @param {Raw} v */
  const entry = (v) => {
    /** @type {Raw} */
    const e = {};
    const t = clean(v.title, 120), de = clean(v.description, 320);
    if (t) e.title = t;
    if (de) e.description = de;
    if (typeof v.noindex === "boolean") e.noindex = v.noindex;
    return e;
  };
  return {
    version: 1,
    site,
    pages: map(d.pages, /^\/[a-z0-9/-]{0,60}$/, 100, entry),
    categories: map(d.categories, /^[a-z0-9-]{1,80}$/, 300, entry),
    products: map(d.products, /^pos-[A-Za-z0-9_-]{1,60}$/, 3000, (v) => {
      /** @type {Raw} */
      const e = {};
      const de = clean(v.description, 500), alt = clean(v.imageAlt, 200);
      if (de) e.description = de;
      if (alt) e.imageAlt = alt;
      return e;
    }),
  };
}

const slug = (/** @type {string} */ s) =>
  s.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const xmlEscape = (/** @type {string} */ s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * @param {{ password?: string; posBase?: string }} config
 * @returns {(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, next?: () => void) => Promise<void>}
 */
export function createSeoApi({ password = "", posBase = "" }) {
  const pw = password.trim();
  const secret = randomBytes(32);
  /** @type {Map<string, number[]>} */
  const failures = new Map();
  /** @type {{ at: number; xml: string } | null} */
  let sitemapCache = null;

  const read = () => {
    try {
      return existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : { version: 1, site: {}, pages: {}, categories: {}, products: {} };
    } catch {
      return { version: 1, site: {}, pages: {}, categories: {}, products: {} };
    }
  };
  const sign = (/** @type {string} */ exp) => createHmac("sha256", secret).update(exp).digest("base64url");
  const validToken = (/** @type {unknown} */ header) => {
    const m = /^Bearer (\d+)\.([A-Za-z0-9_-]+)$/.exec(String(header ?? ""));
    if (!m || Number(m[1]) < Date.now()) return false;
    const a = Buffer.from(sign(m[1])), b = Buffer.from(m[2]);
    return a.length === b.length && timingSafeEqual(a, b);
  };

  async function sitemap() {
    if (sitemapCache && Date.now() - sitemapCache.at < 3600_000) return sitemapCache.xml;
    const seo = read();
    const cats = new Set();
    try {
      const base = posBase.replace(/\/+$/, "");
      for (let page = 1, last = 1; page <= last && page <= 20; page++) {
        const r = await fetch(`${base}/products?per_page=100&page=${page}`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
        if (!r.ok) break;
        const body = /** @type {Raw} */ (await r.json());
        const list = body.products?.data ?? body.data ?? [];
        last = Number(body.products?.last_page ?? body.last_page ?? 1);
        for (const p of list) {
          if (p.is_active === false || p.is_available === false) continue;
          const name = typeof p.category === "object" && p.category ? p.category.name : p.category_name ?? p.category;
          if (typeof name === "string" && slug(name)) cats.add(slug(name));
        }
      }
    } catch {
      // Without the menu the sitemap still lists the main pages.
    }
    const urls = [
      ...SITEMAP_PAGES.filter((p) => !seo.pages?.[p]?.noindex),
      ...[...cats].filter((c) => !seo.categories?.[c]?.noindex).map((c) => `/menu/${c}`),
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
      .map((u) => `  <url><loc>${xmlEscape(SITE + u)}</loc></url>`)
      .join("\n")}\n</urlset>\n`;
    sitemapCache = { at: Date.now(), xml };
    return xml;
  }

  return async function seoApi(req, res, next) {
    const url = new URL(req.url ?? "/", "http://local");
    const route = url.pathname === "/sitemap.xml" ? "/sitemap" : url.pathname.startsWith("/seo-api/") ? url.pathname.slice(8) : null;
    if (!route) return next?.();
    /** @param {number} status @param {unknown} body @param {string} [type] */
    const send = (status, body, type = "application/json; charset=utf-8") => {
      res.statusCode = status;
      res.setHeader("Content-Type", type);
      res.setHeader("Cache-Control", route === "/sitemap" ? "public, max-age=3600" : route === "/data" ? "no-cache" : "no-store");
      res.end(typeof body === "string" ? body : JSON.stringify(body));
    };
    const readBody = async () => {
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 400_000) throw new Error("too large");
      }
      return JSON.parse(raw || "{}");
    };

    try {
      if (route === "/data" && req.method === "GET") return send(200, read());
      if (route === "/sitemap" && req.method === "GET") return send(200, await sitemap(), "application/xml; charset=utf-8");

      if (route === "/login" && req.method === "POST") {
        if (!pw) return send(503, { message: "The admin password isn't set up yet (SEO_ADMIN_PASSWORD)." });
        const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "?").split(",")[0];
        const recent = (failures.get(ip) ?? []).filter((t) => t > Date.now() - 15 * 60_000);
        if (recent.length >= 10) return send(429, { message: "Too many attempts. Please wait 15 minutes." });
        const body = await readBody();
        const given = createHash("sha256").update(String(body.password ?? "")).digest();
        const want = createHash("sha256").update(pw).digest();
        if (!timingSafeEqual(given, want)) {
          failures.set(ip, [...recent, Date.now()]);
          return send(401, { message: "Wrong password." });
        }
        failures.delete(ip);
        const exp = String(Date.now() + TOKEN_HOURS * 3600_000);
        return send(200, { token: `${exp}.${sign(exp)}` });
      }

      if (!validToken(req.headers.authorization)) return send(401, { message: "Please log in again." });
      if (route === "/check" && req.method === "GET") return send(200, { ok: true, storage: { persistent: true, where: "data/seo.json" } });
      if (route === "/save" && req.method === "POST") {
        const data = { ...sanitiseSeo(await readBody()), updatedAt: new Date().toISOString() };
        mkdirSync(dirname(FILE), { recursive: true });
        if (existsSync(FILE)) writeFileSync(FILE.replace(/\.json$/, ".previous.json"), readFileSync(FILE));
        writeFileSync(FILE + ".tmp", JSON.stringify(data, null, 1));
        renameSync(FILE + ".tmp", FILE);
        sitemapCache = null;
        return send(200, { ok: true, updatedAt: data.updatedAt, data });
      }
      return send(404, { message: "Not found" });
    } catch (error) {
      console.error("[seo-api]", error instanceof Error ? error.message : error);
      return send(400, { message: "Could not save. Please check the data and try again." });
    }
  };
}
