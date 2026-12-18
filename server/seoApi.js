// @ts-check
/**
 * SEO settings API for the admin portal (/admin). Node version for development and the Node server;
 * the live site uses the PHP twin in public/seo-api/ (index.php, router.php, lib.php). Keep them in step.
 *
 *   GET    /seo-api/data       → saved SEO settings (public copy leaves out custom scripts)
 *   POST   /seo-api/notfound   { path, referrer } ← the website reports a 404
 *   POST   /seo-api/login      { password } → { token }
 *   GET    /seo-api/check      (token) → { ok, storage }
 *   POST   /seo-api/save       (token) settings → { ok, updatedAt, data }
 *   GET    /seo-api/notfound   (token) → 404 list;  DELETE clears it
 *   GET    /seo-api/sitemap, /sitemap.xml, /seo-api/robots, /robots.txt
 *   Any page path with a redirect set in the admin → 301/302.
 *
 * Password: SEO_ADMIN_PASSWORD. Settings: data/seo.json (git-ignored).
 */

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanSettings } from "./seoSpec.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
const FILE = join(DATA, "seo.json");
const NOTFOUND = join(DATA, "notfound.json");
const DEFAULTS = JSON.parse(readFileSync(join(ROOT, "src", "config", "seo-defaults.json"), "utf8"));
const SPEC = JSON.parse(readFileSync(join(ROOT, "src", "config", "seo-spec.json"), "utf8"));
const TOKEN_HOURS = 12;

/** @typedef {Record<string, any>} Raw */

const slug = (/** @type {string} */ s) =>
  s.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const xmlEscape = (/** @type {string} */ s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const readJson = (/** @type {string} */ f, /** @type {any} */ fallback) => {
  try {
    return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : fallback;
  } catch {
    return fallback;
  }
};
const writeJson = (/** @type {string} */ f, /** @type {unknown} */ d) => {
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f + ".tmp", JSON.stringify(d, null, 1));
  renameSync(f + ".tmp", f);
};

/** Saved settings with every group present. */
export function readSeo() {
  /** @type {Raw} */
  const d = readJson(FILE, {});
  for (const k of ["site", "pages", "categories", "products"]) if (!d[k] || typeof d[k] !== "object") d[k] = {};
  if (!Array.isArray(d.redirects)) d.redirects = [];
  return d;
}

/** @param {string} path @param {Raw} seo @returns {[string, number] | null} */
export function redirectFor(path, seo) {
  const norm = path.toLowerCase().replace(/\/+$/, "") || "/";
  for (const r of seo.redirects) {
    const from = String(r.from ?? "").toLowerCase().replace(/\/+$/, "") || "/";
    if (from === norm && r.to && r.to !== path) return [r.to, r.code === 302 ? 302 : 301];
  }
  return null;
}

export const robotsTxt = (/** @type {Raw} */ seo) => `${(seo.site.robotsTxt || DEFAULTS.robotsTxt).trim()}\n`;

/**
 * @param {{ password?: string; posBase?: string }} config
 * @returns {(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, next?: () => void) => Promise<void>}
 */
export function createSeoApi({ password = "", posBase = "" }) {
  const pw = password.trim();
  const secret = randomBytes(32);
  /** @type {Map<string, number[]>} */
  const failures = new Map();
  /** @type {{ at: number; cats: string[] } | null} */
  let catCache = null;

  const sign = (/** @type {string} */ exp) => createHmac("sha256", secret).update(exp).digest("base64url");
  const validToken = (/** @type {unknown} */ header) => {
    const m = /^Bearer (\d+)\.([A-Za-z0-9_-]+)$/.exec(String(header ?? ""));
    if (!m || Number(m[1]) < Date.now()) return false;
    const a = Buffer.from(sign(m[1])), b = Buffer.from(m[2]);
    return a.length === b.length && timingSafeEqual(a, b);
  };

  async function categories() {
    if (catCache && Date.now() - catCache.at < 3600_000) return catCache.cats;
    const cats = new Set();
    try {
      const base = posBase.replace(/\/+$/, "") || "https://pos.paradisegap.co.uk/api";
      for (let page = 1, last = 1; page <= last && page <= 20; page++) {
        const r = await fetch(`${base}/products?per_page=100&page=${page}`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
        if (!r.ok) break;
        const body = /** @type {Raw} */ (await r.json());
        last = Number(body.products?.last_page ?? body.last_page ?? 1);
        for (const p of body.products?.data ?? body.data ?? []) {
          if (p.is_active === false || p.is_available === false) continue;
          const name = typeof p.category === "object" && p.category ? p.category.name : p.category_name ?? p.category;
          if (typeof name === "string" && slug(name)) cats.add(slug(name));
        }
      }
    } catch {
      // Without the menu the sitemap still lists the main pages.
    }
    catCache = { at: Date.now(), cats: [...cats] };
    return catCache.cats;
  }

  async function sitemap() {
    const seo = readSeo();
    const lastmod = (seo.updatedAt ?? new Date().toISOString()).slice(0, 10);
    /** @type {string[]} */
    const rows = [];
    const add = (/** @type {string} */ loc, /** @type {number} */ prio, /** @type {string} */ freq) =>
      rows.push(`  <url><loc>${xmlEscape(loc)}</loc><lastmod>${lastmod}</lastmod><changefreq>${freq}</changefreq><priority>${Number(prio).toFixed(1)}</priority></url>`);
    for (const p of DEFAULTS.pages) {
      const o = seo.pages[p.path] ?? {};
      if (o.noindex ?? p.noindex) continue;
      add(DEFAULTS.siteUrl + p.path, o.priority ?? p.priority ?? 0.5, o.changefreq ?? p.changefreq ?? "monthly");
    }
    const sm = seo.site.sitemap ?? {};
    for (const c of await categories()) {
      const o = seo.categories[c] ?? {};
      if (o.noindex) continue;
      add(`${DEFAULTS.siteUrl}/menu/${c}`, o.priority ?? sm.categoryPriority ?? DEFAULTS.sitemap.categoryPriority, o.changefreq ?? sm.categoryChangefreq ?? DEFAULTS.sitemap.categoryChangefreq);
    }
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}\n</urlset>\n`;
  }

  return async function seoApi(req, res, next) {
    const url = new URL(req.url ?? "/", "http://local");
    const p = url.pathname;
    const route = p === "/sitemap.xml" ? "/sitemap" : p === "/robots.txt" ? "/robots" : p.startsWith("/seo-api/") ? p.slice(8).replace(/\/$/, "") : null;

    if (!route) {
      // Page requests: apply the admin's redirects.
      if (req.method === "GET" && !/\.[a-z0-9]+$/i.test(p) && !p.startsWith("/@") && !p.startsWith("/src/") && !p.startsWith("/node_modules/")) {
        const r = redirectFor(p, readSeo());
        if (r) {
          res.statusCode = r[1];
          res.setHeader("Location", r[0] + (url.search && !r[0].includes("?") ? url.search : ""));
          return void res.end();
        }
      }
      return next?.();
    }

    /** @param {number} status @param {unknown} body @param {string} [type] @param {string} [cache] */
    const send = (status, body, type = "application/json; charset=utf-8", cache = "no-store") => {
      res.statusCode = status;
      res.setHeader("Content-Type", type);
      res.setHeader("Cache-Control", cache);
      res.end(body === "" ? undefined : typeof body === "string" ? body : JSON.stringify(body));
    };
    const readBody = async (max = 600_000) => {
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > max) throw new Error("too large");
      }
      return JSON.parse(raw || "{}");
    };
    const authed = validToken(req.headers.authorization);

    try {
      if (route === "/data" && req.method === "GET") {
        const d = readSeo();
        if (!authed) {
          delete d.site.headScripts;
          delete d.site.footerScripts;
          for (const g of ["pages", "categories"]) for (const k of Object.keys(d[g])) delete d[g][k].headScripts;
        }
        return send(200, d, undefined, authed ? "no-store" : "no-cache");
      }
      if (route === "/sitemap" && req.method === "GET") return send(200, await sitemap(), "application/xml; charset=utf-8");
      if (route === "/robots" && req.method === "GET") return send(200, robotsTxt(readSeo()), "text/plain; charset=utf-8");

      if (route === "/notfound" && req.method === "POST") {
        const body = await readBody(4000);
        const path = typeof body.path === "string" && /^\/(?!\/)\S{0,299}$/.test(body.path) ? body.path : null;
        if (!path) return send(400, { message: "Bad path." });
        /** @type {Record<string, Raw>} */
        const list = readJson(NOTFOUND, {});
        const key = path.toLowerCase();
        const e = list[key] ?? { path, count: 0, first: new Date().toISOString() };
        e.count++;
        e.last = new Date().toISOString();
        if (typeof body.referrer === "string" && body.referrer) e.referrer = body.referrer.slice(0, 300);
        list[key] = e;
        writeJson(NOTFOUND, Object.fromEntries(Object.entries(list).sort((a, b) => String(b[1].last).localeCompare(String(a[1].last))).slice(0, 500)));
        return send(204, "");
      }

      if (route === "/login" && req.method === "POST") {
        if (!pw) return send(503, { message: "The admin password isn't set up yet (SEO_ADMIN_PASSWORD)." });
        const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "?").split(",")[0];
        const recent = (failures.get(ip) ?? []).filter((t) => t > Date.now() - 15 * 60_000);
        if (recent.length >= 10) return send(429, { message: "Too many attempts. Please wait 15 minutes." });
        const body = await readBody(2000);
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

      if (!authed) return send(401, { message: "Please log in again." });
      if (route === "/check" && req.method === "GET") return send(200, { ok: true, storage: { persistent: true, where: "data/seo.json" } });
      if (route === "/notfound" && req.method === "GET") {
        const items = Object.values(readJson(NOTFOUND, {})).sort((a, b) => b.count - a.count);
        return send(200, { items });
      }
      if (route === "/notfound" && req.method === "DELETE") {
        writeJson(NOTFOUND, {});
        return send(200, { ok: true });
      }
      if (route === "/save" && req.method === "POST") {
        const data = { ...cleanSettings(SPEC, await readBody()), updatedAt: new Date().toISOString() };
        if (existsSync(FILE)) writeFileSync(join(DATA, "seo.previous.json"), readFileSync(FILE));
        writeJson(FILE, data);
        return send(200, { ok: true, updatedAt: data.updatedAt, data });
      }
      return send(404, { message: "Not found" });
    } catch (error) {
      console.error("[seo-api]", error instanceof Error ? error.message : error);
      return send(400, { message: "Could not read the request. Please try again." });
    }
  };
}
