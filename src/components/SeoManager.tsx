import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { CONTACT, OPENING_HOURS } from "../config/contact";
import { SOCIAL_LINKS } from "../config/site";
import { useMenu } from "../context/menuStore";
import { menuImage, productImageName, startingPrice, type Product } from "../data/menu";
import { absUrl, DEFAULT_DESCRIPTION, PAGE_DEFAULTS, resolveCategory, resolvePage, SEO_DEFAULTS, SITE_URL, useSeoData, type ResolvedSeo, type SeoData } from "../lib/seo";

function setMeta(attr: "name" | "property", key: string, content: string | undefined) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!content) return void el?.remove();
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.content = content;
}
function setLink(rel: string, href: string | undefined, hreflang?: string) {
  const sel = hreflang ? `link[rel="${rel}"][hreflang="${hreflang}"]` : `link[rel="${rel}"]:not([hreflang])`;
  let el = document.head.querySelector<HTMLLinkElement>(sel);
  if (!href) return void el?.remove();
  if (!el) {
    el = document.createElement("link");
    el.rel = rel;
    if (hreflang) el.hreflang = hreflang;
    document.head.appendChild(el);
  }
  el.href = href;
}
function setJsonLd(graph: object[]) {
  document.getElementById("seo-ld")?.remove();
  if (!graph.length) return;
  const el = document.createElement("script");
  el.type = "application/ld+json";
  el.id = "seo-ld";
  el.textContent = JSON.stringify({ "@context": "https://schema.org", "@graph": graph });
  document.head.appendChild(el);
}

function restaurantLd(seo: SeoData): object {
  const sc = { ...SEO_DEFAULTS.schema, ...seo.site.schema };
  const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const h = OPENING_HOURS[0];
  const sameAs = [...SOCIAL_LINKS.map((s) => s.href), ...(sc.sameAs ?? "").split(/\s+/).filter((u) => /^https:\/\//.test(u))];
  return {
    "@type": "Restaurant",
    "@id": `${SITE_URL}/#restaurant`,
    name: sc.name,
    ...(sc.legalName ? { legalName: sc.legalName } : {}),
    ...(sc.description ? { description: sc.description } : {}),
    ...(sc.foundingDate ? { foundingDate: sc.foundingDate } : {}),
    url: `${SITE_URL}/`,
    image: absUrl(seo.site.ogImage || SEO_DEFAULTS.ogImage),
    logo: absUrl(sc.logo || SEO_DEFAULTS.schema.logo),
    telephone: CONTACT.phones[0],
    email: CONTACT.emails[0],
    address: { "@type": "PostalAddress", streetAddress: "121 Bath Rd", addressLocality: "Slough", postalCode: "SL1 3UW", addressCountry: "GB" },
    ...(CONTACT.address.lat && CONTACT.address.lng ? { geo: { "@type": "GeoCoordinates", latitude: CONTACT.address.lat, longitude: CONTACT.address.lng } } : {}),
    ...(h?.open && h.close ? { openingHoursSpecification: [{ "@type": "OpeningHoursSpecification", dayOfWeek: days, opens: h.open, closes: h.close }] } : {}),
    servesCuisine: (sc.cuisines ?? "").split(",").map((c) => c.trim()).filter(Boolean),
    priceRange: sc.priceRange,
    acceptsReservations: false,
    hasMenu: `${SITE_URL}/menu`,
    sameAs: [...new Set(sameAs)],
  };
}

function menuItemLd(p: Product, seo: SeoData) {
  const img = productImageName(p);
  const description = seo.products[p.id]?.description || p.description;
  return {
    "@type": "MenuItem",
    name: p.name,
    ...(description ? { description } : {}),
    ...(!img.endsWith("logo-512.webp") ? { image: absUrl(menuImage(img, 1080)) } : {}),
    offers: { "@type": "Offer", price: (startingPrice(p) / 100).toFixed(2), priceCurrency: "GBP" },
  };
}

const crumbs = (items: [string, string][]) => ({
  "@type": "BreadcrumbList",
  itemListElement: items.map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: `${SITE_URL}${path}` })),
});

/** The resolved SEO for a path (page or menu category), or null. */
export function useCurrentSeo(): ResolvedSeo | null {
  const { pathname } = useLocation();
  const seo = useSeoData();
  const { getCategory } = useMenu();
  const path = pathname.replace(/\/+$/, "") || "/";
  const page = PAGE_DEFAULTS.find((p) => p.path === path);
  if (page) return resolvePage(page, seo);
  const m = path.match(/^\/menu\/([^/]+)$/);
  const c = m ? getCategory(m[1]) : undefined;
  return c ? resolveCategory(c.id, c.name, seo) : null;
}

/**
 * Sets the page title, description, canonical link, robots, social-share tags, verification codes,
 * hreflang and Google structured data for the current page, using the admin portal's settings.
 * On the live site the server writes the same tags into the HTML first (public/seo-api/router.php).
 */
export function SeoManager() {
  const { pathname } = useLocation();
  const seo = useSeoData();
  const { categories, getCategory, productsInCategory, status } = useMenu();
  const current = useCurrentSeo();

  useEffect(() => {
    const path = pathname.replace(/\/+$/, "") || "/";
    const s = seo.site;
    const catMatch = path.match(/^\/menu\/([^/]+)$/);
    const category = catMatch ? getCategory(catMatch[1]) : undefined;
    const loadingCategory = !!catMatch && !category && status !== "ready";

    let r = current;
    if (!r) {
      const title = path === "/admin" ? "SEO Admin" : loadingCategory ? "Menu" : "Page Not Found";
      r = {
        kind: "page",
        key: path,
        path,
        label: title,
        entry: {},
        title,
        fullTitle: `${title}${s.titleSuffix ?? SEO_DEFAULTS.titleSuffix}`,
        description: s.defaultDescription || DEFAULT_DESCRIPTION,
        noindex: !loadingCategory,
        nofollow: false,
        canonical: `${SITE_URL}${path}`,
        ogTitle: title,
        ogDescription: s.defaultDescription || DEFAULT_DESCRIPTION,
        ogImage: absUrl(s.ogImage || SEO_DEFAULTS.ogImage),
      };
    }

    const graph: object[] = [];
    const withCrumbs = s.breadcrumbs !== false;
    if (path === "/") {
      graph.push(restaurantLd(seo));
      if (s.websiteSchema !== false) graph.push({ "@type": "WebSite", "@id": `${SITE_URL}/#website`, name: { ...SEO_DEFAULTS.schema, ...s.schema }.name, url: `${SITE_URL}/`, inLanguage: s.hreflang || SEO_DEFAULTS.hreflang });
    } else if (path === "/menu" && status === "ready") {
      graph.push({
        "@type": "Menu",
        "@id": `${SITE_URL}/menu#menu`,
        name: `${{ ...SEO_DEFAULTS.schema, ...s.schema }.name} Menu`,
        url: r.canonical,
        inLanguage: "en-GB",
        hasMenuSection: categories.map((c) => ({ "@type": "MenuSection", name: c.name, url: `${SITE_URL}/menu/${c.id}`, hasMenuItem: productsInCategory(c.id).map((p) => menuItemLd(p, seo)) })),
      });
    } else if (category) {
      graph.push({ "@type": "MenuSection", name: category.name, url: r.canonical, hasMenuItem: productsInCategory(category.id).map((p) => menuItemLd(p, seo)) });
    }
    if (withCrumbs && !r.noindex && path !== "/") graph.push(crumbs(category ? [["Home", "/"], ["Menu", "/menu"], [category.name, path]] : [["Home", "/"], [r.label, path]]));
    if (!r.noindex && r.entry.faqs?.length)
      graph.push({ "@type": "FAQPage", mainEntity: r.entry.faqs.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) });
    if (!r.noindex && r.entry.schemaService)
      graph.push({ "@type": "Service", name: r.title, description: r.description, url: r.canonical, provider: { "@id": `${SITE_URL}/#restaurant` }, areaServed: { "@type": "City", name: "Slough" } });

    document.title = r.fullTitle;
    setMeta("name", "description", r.description);
    setMeta("name", "robots", `${r.noindex ? "noindex" : "index"}, ${r.nofollow ? "nofollow" : "follow"}${r.noindex ? "" : ", max-image-preview:large"}`);
    setMeta("name", "keywords", undefined);
    setLink("canonical", r.canonical);
    setMeta("property", "og:type", "website");
    setMeta("property", "og:site_name", { ...SEO_DEFAULTS.schema, ...s.schema }.name);
    setMeta("property", "og:locale", "en_GB");
    setMeta("property", "og:title", r.ogTitle);
    setMeta("property", "og:description", r.ogDescription);
    setMeta("property", "og:url", r.canonical);
    setMeta("property", "og:image", r.ogImage);
    setMeta("property", "fb:app_id", s.facebookAppId);
    setMeta("name", "twitter:card", "summary_large_image");
    setMeta("name", "twitter:site", s.twitterHandle ? `@${s.twitterHandle.replace(/^@/, "")}` : undefined);
    setMeta("name", "twitter:title", r.ogTitle);
    setMeta("name", "twitter:description", r.ogDescription);
    setMeta("name", "twitter:image", r.ogImage);
    setMeta("name", "google-site-verification", s.googleVerification);
    setMeta("name", "msvalidate.01", s.bingVerification);
    const lang = s.hreflangEnabled && !r.noindex ? s.hreflang || SEO_DEFAULTS.hreflang : undefined;
    document.head.querySelectorAll('link[rel="alternate"][hreflang]').forEach((l) => l.remove());
    if (lang) {
      setLink("alternate", r.canonical, lang);
      setLink("alternate", r.canonical, "x-default");
    }
    setJsonLd(graph);
  }, [pathname, seo, current, categories, getCategory, productsInCategory, status]);

  return null;
}
