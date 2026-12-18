/**
 * SEO settings: titles, descriptions, keywords, social tags, structured data, content and images for
 * pages, menu categories and products.
 *
 * Defaults live in src/config/seo-defaults.json (shared with the PHP router and the Node API). The admin
 * portal (/admin) can override any of them; overrides are stored on the server (/seo-api) and loaded once
 * per visit. If they can't be loaded, the defaults are used, so the site never loses its SEO.
 */
import { useEffect, useState } from "react";
import DEFAULTS from "../config/seo-defaults.json";

export const SITE_URL = DEFAULTS.siteUrl;
export const DEFAULT_OG_IMAGE = DEFAULTS.ogImage;
export const TITLE_SUFFIX = DEFAULTS.titleSuffix;
export const DEFAULT_DESCRIPTION = DEFAULTS.description;
export const SEO_DEFAULTS = DEFAULTS;

export type ChangeFreq = "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";
export const CHANGE_FREQS: ChangeFreq[] = ["always", "hourly", "daily", "weekly", "monthly", "yearly", "never"];

export interface SeoEntry {
  title?: string;
  description?: string;
  focusKeyword?: string;
  /** Secondary keywords, comma separated. */
  keywords?: string;
  canonical?: string;
  noindex?: boolean;
  nofollow?: boolean;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  /** Extra HTML for this page's <head> (live site only, written in by the server). */
  headScripts?: string;
  /** Visible SEO text shown near the bottom of the page. */
  contentTitle?: string;
  content?: string;
  /** Visible FAQ, also sent to Google as FAQ data: [question, answer]. */
  faqs?: [string, string][];
  /** Describe this page to Google as a service the restaurant offers. */
  schemaService?: boolean;
  priority?: number;
  changefreq?: ChangeFreq;
}

export interface ProductSeo {
  description?: string;
  imageAlt?: string;
  imageTitle?: string;
}

export interface Redirect {
  from: string;
  to: string;
  code: 301 | 302;
}

export interface SiteSeo {
  titleSuffix?: string;
  defaultDescription?: string;
  ogImage?: string;
  twitterHandle?: string;
  facebookAppId?: string;
  googleVerification?: string;
  bingVerification?: string;
  headScripts?: string;
  footerScripts?: string;
  robotsTxt?: string;
  hreflang?: string;
  hreflangEnabled?: boolean;
  breadcrumbs?: boolean;
  websiteSchema?: boolean;
  lazyImages?: boolean;
  templates?: { categoryTitle?: string; categoryDescription?: string };
  sitemap?: { categoryPriority?: number; categoryChangefreq?: ChangeFreq };
  schema?: { name?: string; legalName?: string; logo?: string; priceRange?: string; cuisines?: string; sameAs?: string; foundingDate?: string; description?: string };
}

export interface SeoData {
  version?: number;
  updatedAt?: string;
  site: SiteSeo;
  pages: Record<string, SeoEntry>;
  categories: Record<string, SeoEntry>;
  products: Record<string, ProductSeo>;
  redirects: Redirect[];
}

export const EMPTY_SEO: SeoData = { site: {}, pages: {}, categories: {}, products: {}, redirects: [] };

export interface PageDefault {
  path: string;
  label: string;
  title: string;
  description: string;
  noindex?: boolean;
  priority?: number;
  changefreq?: string;
}
export const PAGE_DEFAULTS: PageDefault[] = DEFAULTS.pages;

/** Google shows roughly this many characters. */
export const TITLE_LIMIT = 60;
export const DESCRIPTION_LIMIT = 160;

/** Default title and description for a menu category page (/menu/<id>), from the admin's templates. */
export function categoryDefaults(name: string, data: SeoData = EMPTY_SEO) {
  const t = data.site.templates ?? {};
  const fill = (s: string) => s.replace(/\{name\}/g, name).replace(/\{name_lower\}/g, name.toLowerCase());
  const long = fill(t.categoryTitle || DEFAULTS.templates.categoryTitle);
  return {
    title: long.length <= TITLE_LIMIT || t.categoryTitle ? long : fill(DEFAULTS.templates.categoryTitleShort),
    description: fill(t.categoryDescription || DEFAULTS.templates.categoryDescription).slice(0, DESCRIPTION_LIMIT),
  };
}

/** Adds the brand to a title unless it already names it. */
export function fullTitle(title: string, data: SeoData = EMPTY_SEO) {
  const suffix = data.site.titleSuffix ?? TITLE_SUFFIX;
  return title.includes("Paradise") ? title : `${title}${suffix}`;
}

/** Everything about one page or category with the admin's changes applied over the defaults. */
export interface ResolvedSeo {
  kind: "page" | "category";
  key: string;
  path: string;
  label: string;
  entry: SeoEntry;
  title: string;
  fullTitle: string;
  description: string;
  noindex: boolean;
  nofollow: boolean;
  canonical: string;
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
}

export const absUrl = (u: string) => (/^https?:\/\//.test(u) ? u : `${SITE_URL}${u.startsWith("/") ? "" : "/"}${u}`);

export function resolvePage(page: PageDefault, data: SeoData): ResolvedSeo {
  const e = data.pages[page.path] ?? {};
  return resolve("page", page.path, page.path, page.label, e, page.title, page.description, e.noindex ?? !!page.noindex, data);
}

export function resolveCategory(id: string, name: string, data: SeoData): ResolvedSeo {
  const e = data.categories[id] ?? {};
  const d = categoryDefaults(name, data);
  return resolve("category", id, `/menu/${id}`, name, e, d.title, d.description, !!e.noindex, data);
}

function resolve(kind: ResolvedSeo["kind"], key: string, path: string, label: string, e: SeoEntry, defTitle: string, defDesc: string, noindex: boolean, data: SeoData): ResolvedSeo {
  const title = e.title?.trim() || defTitle;
  const description = e.description?.trim() || defDesc;
  const ft = fullTitle(title, data);
  return {
    kind,
    key,
    path,
    label,
    entry: e,
    title,
    fullTitle: ft,
    description,
    noindex,
    nofollow: !!e.nofollow,
    canonical: e.canonical?.trim() ? absUrl(e.canonical.trim()) : `${SITE_URL}${path === "/" ? "/" : path}`,
    ogTitle: e.ogTitle?.trim() || ft,
    ogDescription: e.ogDescription?.trim() || description,
    ogImage: absUrl(e.ogImage?.trim() || data.site.ogImage?.trim() || DEFAULT_OG_IMAGE),
  };
}

// ---------- Loading (once per visit, shared by every component) ----------

let cache: SeoData | null = null;
let pending: Promise<SeoData> | null = null;
const listeners = new Set<(d: SeoData) => void>();

export function normaliseSeo(raw: unknown): SeoData {
  const d = (raw && typeof raw === "object" ? raw : {}) as Partial<SeoData>;
  const obj = <T>(v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as T) : ({} as T));
  return {
    version: d.version,
    updatedAt: d.updatedAt,
    site: obj(d.site),
    pages: obj(d.pages),
    categories: obj(d.categories),
    products: obj(d.products),
    redirects: Array.isArray(d.redirects) ? d.redirects : [],
  };
}

export function loadSeo(): Promise<SeoData> {
  if (cache) return Promise.resolve(cache);
  pending ??= fetch("/seo-api/data", { headers: { Accept: "application/json" } })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => normaliseSeo(j))
    .catch(() => EMPTY_SEO)
    .then((d) => {
      cache = d;
      listeners.forEach((l) => l(d));
      return d;
    });
  return pending;
}

/** Called by the admin portal after saving, so the open site uses the new values straight away. */
export function setSeoCache(d: SeoData) {
  cache = normaliseSeo(d);
  listeners.forEach((l) => l(cache as SeoData));
}

export function useSeoData() {
  const [data, setData] = useState<SeoData>(cache ?? EMPTY_SEO);
  useEffect(() => {
    listeners.add(setData);
    void loadSeo().then(setData);
    return () => void listeners.delete(setData);
  }, []);
  return data;
}

/** The photo text for a product: the admin's text, else the product name. */
export function productAlt(data: SeoData, product: { id: string; imageAlt: string }) {
  return data.products[product.id]?.imageAlt?.trim() || product.imageAlt;
}

/** Image hover title set in the admin, if any. */
export const productImageTitle = (data: SeoData, product: { id: string }) => data.products[product.id]?.imageTitle?.trim() || undefined;

/** Whether product photos load lazily (admin setting; on by default). */
export const lazyImages = (data: SeoData) => data.site.lazyImages !== false;

/** Reports a page that showed "not found" to the admin's 404 monitor. */
export function reportNotFound(path: string) {
  try {
    const body = JSON.stringify({ path: path.slice(0, 300), referrer: document.referrer.slice(0, 300) });
    if (!navigator.sendBeacon?.("/seo-api/notfound", new Blob([body], { type: "application/json" }))) {
      void fetch("/seo-api/notfound", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true });
    }
  } catch {
    // Reporting is best effort.
  }
}
