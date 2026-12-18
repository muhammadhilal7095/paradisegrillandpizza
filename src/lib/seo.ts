/**
 * SEO settings: titles, descriptions and image text for pages, menu categories and products.
 *
 * Every value has a sensible default written here. The admin portal (/admin) can override any of them;
 * overrides are stored on the server (/seo-api) and loaded once per visit. If they can't be loaded,
 * the defaults are used, so the site never loses its SEO.
 */
import { useEffect, useState } from "react";

export const SITE_URL = "https://paradisegap.co.uk";
export const DEFAULT_OG_IMAGE = "/images/hero/home-feast-1672.webp";

export interface SeoEntry {
  title?: string;
  description?: string;
  /** Keep the page out of Google. */
  noindex?: boolean;
}

export interface ProductSeo {
  /** Description used in Google's menu data (the visible menu keeps the POS description). */
  description?: string;
  /** Text describing the photo, for Google Images and screen readers. */
  imageAlt?: string;
}

export interface SeoData {
  version: 1;
  updatedAt?: string;
  site: { titleSuffix?: string; defaultDescription?: string; ogImage?: string };
  pages: Record<string, SeoEntry>;
  categories: Record<string, SeoEntry>;
  products: Record<string, ProductSeo>;
}

export const EMPTY_SEO: SeoData = { version: 1, site: {}, pages: {}, categories: {}, products: {} };

export const TITLE_SUFFIX = " | Paradise Grill & Pizza";
export const DEFAULT_DESCRIPTION =
  "Stone-baked pizza, peri peri chicken, fried chicken, burgers, kebabs and curries on Bath Road, Slough. Order online for collection or delivery.";

/** Every page Google may see, with its default title and description. */
export const PAGE_DEFAULTS: { path: string; label: string; title: string; description: string; noindex?: boolean }[] = [
  { path: "/", label: "Home", title: "Paradise Grill & Pizza Slough | Pizza, Peri Peri & Chicken", description: "Order stone-baked pizza, peri peri chicken, fried chicken, burgers, kebabs and curries from Paradise Grill & Pizza, Bath Road, Slough. Collection or delivery." },
  { path: "/menu", label: "Menu", title: "Takeaway Menu | Paradise Grill & Pizza, Slough", description: "Our full menu: pizzas, peri peri chicken, fried chicken, burgers, kebabs, wraps, curries, sides and drinks. Order online in Slough for collection or delivery." },
  { path: "/offers", label: "Deals", title: "Meal Deals & Offers | Paradise Grill & Pizza Slough", description: "Family pizza deals, fried chicken buckets and combo meals from Paradise Grill & Pizza in Slough. Order online for collection or delivery." },
  { path: "/gallery", label: "Gallery", title: "Food Gallery | Paradise Grill & Pizza Slough", description: "Photos of our pizzas, peri peri chicken, burgers and kebabs, cooked fresh to order at Paradise Grill & Pizza on Bath Road, Slough." },
  { path: "/about", label: "About", title: "About Us | Paradise Grill & Pizza, Bath Road Slough", description: "Paradise Grill & Pizza is a local takeaway on Bath Road, Slough, cooking stone-baked pizza, peri peri chicken, burgers, kebabs and curries fresh to order." },
  { path: "/contact", label: "Contact", title: "Contact & Opening Hours | Paradise Grill & Pizza", description: "Call, WhatsApp or visit Paradise Grill & Pizza at 121 Bath Road, Slough SL1 3UW. Open every day from 11:00 AM to 11:00 PM for collection and delivery." },
  { path: "/privacy", label: "Privacy Policy", title: "Privacy Policy", description: "How Paradise Grill & Pizza collects, uses and protects your personal information when you order online, call us or visit our website." },
  { path: "/terms", label: "Terms & Conditions", title: "Terms & Conditions", description: "The terms that apply when you order from Paradise Grill & Pizza online, by phone or in person, including payment, delivery and collection." },
  { path: "/return", label: "Return Policy", title: "Return Policy", description: "What to do if there is a problem with your Paradise Grill & Pizza order, and how we put things right for food ordered online or by phone." },
  { path: "/refund", label: "Refund Policy", title: "Refund Policy", description: "How refunds work for Paradise Grill & Pizza orders paid by card online, including when a refund applies and how long it takes to reach you." },
  { path: "/cart", label: "Cart", title: "Your Cart", description: "Your Paradise Grill & Pizza order.", noindex: true },
  { path: "/checkout", label: "Checkout", title: "Checkout", description: "Complete your Paradise Grill & Pizza order.", noindex: true },
  { path: "/checkout/success", label: "Order confirmed", title: "Order Confirmed", description: "Thank you for your order.", noindex: true },
  { path: "/login", label: "Log in", title: "Log In", description: "Log in to your Paradise Grill & Pizza account.", noindex: true },
  { path: "/register", label: "Register", title: "Create an Account", description: "Create a Paradise Grill & Pizza account.", noindex: true },
  { path: "/forgot-password", label: "Forgot password", title: "Forgot Password", description: "Reset your password.", noindex: true },
  { path: "/reset-password", label: "Reset password", title: "Reset Password", description: "Choose a new password.", noindex: true },
  { path: "/account", label: "My account", title: "My Account", description: "Your Paradise Grill & Pizza account.", noindex: true },
];

/** Default for a menu category page (/menu/<id>). */
export const categoryDefaults = (name: string) => {
  const long = `${name} in Slough | Paradise Grill & Pizza`;
  return {
    title: long.length <= 60 ? long : `${name} | Paradise Grill & Pizza`,
    description: `Order ${name.toLowerCase()} from Paradise Grill & Pizza on Bath Road, Slough. See today's prices and order online for collection or delivery.`.slice(0, 160),
  };
};

/** Google shows roughly this many characters. Used by the admin portal's counters. */
export const TITLE_LIMIT = 60;
export const DESCRIPTION_LIMIT = 160;

/** Adds the brand to a title unless it already names it. */
export function fullTitle(title: string, data: SeoData = EMPTY_SEO) {
  const suffix = data.site.titleSuffix ?? TITLE_SUFFIX;
  return title.includes("Paradise") ? title : `${title}${suffix}`;
}

// ---------- Loading (once per visit, shared by every component) ----------

let cache: SeoData | null = null;
let pending: Promise<SeoData> | null = null;
const listeners = new Set<(d: SeoData) => void>();

function normalise(raw: unknown): SeoData {
  const d = (raw && typeof raw === "object" ? raw : {}) as Partial<SeoData>;
  const obj = <T>(v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as T) : ({} as T));
  return { version: 1, updatedAt: d.updatedAt, site: obj(d.site), pages: obj(d.pages), categories: obj(d.categories), products: obj(d.products) };
}

export function loadSeo(): Promise<SeoData> {
  if (cache) return Promise.resolve(cache);
  pending ??= fetch("/seo-api/data", { headers: { Accept: "application/json" } })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => normalise(j))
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
  cache = normalise(d);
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
