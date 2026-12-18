import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { CONTACT, OPENING_HOURS } from "../config/contact";
import { BRAND, SOCIAL_LINKS } from "../config/site";
import { useMenu } from "../context/menuStore";
import { menuImage, productImageName, startingPrice, type Product } from "../data/menu";
import { categoryDefaults, DEFAULT_DESCRIPTION, DEFAULT_OG_IMAGE, fullTitle, PAGE_DEFAULTS, SITE_URL, useSeoData, type SeoData } from "../lib/seo";

const abs = (u: string) => (/^https?:\/\//.test(u) ? u : `${SITE_URL}${u.startsWith("/") ? "" : "/"}${u}`);

function setMeta(attr: "name" | "property", key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.content = content;
}
function setCanonical(href: string) {
  let el = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!el) {
    el = document.createElement("link");
    el.rel = "canonical";
    document.head.appendChild(el);
  }
  el.href = href;
}
function setJsonLd(data: object | null) {
  document.getElementById("seo-ld")?.remove();
  if (!data) return;
  const el = document.createElement("script");
  el.type = "application/ld+json";
  el.id = "seo-ld";
  el.textContent = JSON.stringify(data);
  document.head.appendChild(el);
}

/** "11:00 AM" style hours aren't used here: schema.org wants 24-hour "HH:MM". */
function restaurantLd(): object {
  const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const h = OPENING_HOURS[0];
  return {
    "@type": "Restaurant",
    "@id": `${SITE_URL}/#restaurant`,
    name: BRAND.name,
    url: `${SITE_URL}/`,
    image: abs(DEFAULT_OG_IMAGE),
    logo: abs("/images/brand/logo-512.png"),
    telephone: CONTACT.phones[0],
    email: CONTACT.emails[0],
    address: { "@type": "PostalAddress", streetAddress: "121 Bath Rd", addressLocality: "Slough", postalCode: "SL1 3UW", addressCountry: "GB" },
    ...(CONTACT.address.lat && CONTACT.address.lng ? { geo: { "@type": "GeoCoordinates", latitude: CONTACT.address.lat, longitude: CONTACT.address.lng } } : {}),
    ...(h?.open && h.close ? { openingHoursSpecification: [{ "@type": "OpeningHoursSpecification", dayOfWeek: days, opens: h.open, closes: h.close }] } : {}),
    servesCuisine: ["Pizza", "Peri Peri Chicken", "Fried Chicken", "Burgers", "Kebabs", "Curries"],
    priceRange: "££",
    acceptsReservations: false,
    hasMenu: `${SITE_URL}/menu`,
    sameAs: SOCIAL_LINKS.map((s) => s.href),
  };
}

function menuItemLd(p: Product, seo: SeoData) {
  const img = productImageName(p);
  return {
    "@type": "MenuItem",
    name: p.name,
    ...((seo.products[p.id]?.description || p.description) ? { description: seo.products[p.id]?.description || p.description } : {}),
    ...(!img.endsWith("logo-512.webp") ? { image: abs(menuImage(img, 1080)) } : {}),
    offers: { "@type": "Offer", price: (startingPrice(p) / 100).toFixed(2), priceCurrency: "GBP" },
  };
}

const crumbs = (items: [string, string][]) => ({
  "@type": "BreadcrumbList",
  itemListElement: items.map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: `${SITE_URL}${path}` })),
});

/**
 * Sets the page title, description, canonical link, robots, social-share tags and Google structured data
 * for the current page, using the admin portal's overrides where set.
 */
export function SeoManager() {
  const { pathname } = useLocation();
  const seo = useSeoData();
  const { categories, getCategory, productsInCategory, status } = useMenu();

  useEffect(() => {
    const path = pathname.replace(/\/+$/, "") || "/";
    const page = PAGE_DEFAULTS.find((p) => p.path === path);
    const catMatch = path.match(/^\/menu\/([^/]+)$/);
    const category = catMatch ? getCategory(catMatch[1]) : undefined;

    let title: string;
    let description: string;
    let noindex = false;
    let ld: object | null = null;

    if (page) {
      const o = seo.pages[path] ?? {};
      title = o.title?.trim() || page.title;
      description = o.description?.trim() || page.description;
      noindex = o.noindex ?? !!page.noindex;
    } else if (category) {
      const d = categoryDefaults(category.name);
      const o = seo.categories[category.id] ?? {};
      title = o.title?.trim() || d.title;
      description = o.description?.trim() || d.description;
      noindex = !!o.noindex;
    } else if (path === "/admin") {
      title = "SEO Admin";
      description = "";
      noindex = true;
    } else {
      // Unknown page, or a category before the menu has loaded.
      title = catMatch && status !== "ready" ? "Menu" : "Page Not Found";
      description = seo.site.defaultDescription || DEFAULT_DESCRIPTION;
      noindex = !(catMatch && status !== "ready");
    }

    const url = `${SITE_URL}${path === "/" ? "/" : path}`;
    if (path === "/") ld = { "@context": "https://schema.org", "@graph": [restaurantLd()] };
    else if (path === "/menu" && status === "ready")
      ld = {
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "Menu",
            "@id": `${SITE_URL}/menu#menu`,
            name: `${BRAND.name} Menu`,
            url,
            inLanguage: "en-GB",
            hasMenuSection: categories.map((c) => ({ "@type": "MenuSection", name: c.name, url: `${SITE_URL}/menu/${c.id}`, hasMenuItem: productsInCategory(c.id).map((p) => menuItemLd(p, seo)) })),
          },
          crumbs([["Home", "/"], ["Menu", "/menu"]]),
        ],
      };
    else if (category)
      ld = {
        "@context": "https://schema.org",
        "@graph": [
          { "@type": "MenuSection", name: category.name, url, hasMenuItem: productsInCategory(category.id).map((p) => menuItemLd(p, seo)) },
          crumbs([["Home", "/"], ["Menu", "/menu"], [category.name, path]]),
        ],
      };
    else if (page && !noindex && path !== "/") ld = { "@context": "https://schema.org", "@graph": [crumbs([["Home", "/"], [page.label, path]])] };

    const finalTitle = fullTitle(title, seo);
    const image = abs(seo.site.ogImage || DEFAULT_OG_IMAGE);
    document.title = finalTitle;
    setMeta("name", "description", description);
    setMeta("name", "robots", noindex ? "noindex, follow" : "index, follow, max-image-preview:large");
    setCanonical(url);
    setMeta("property", "og:type", "website");
    setMeta("property", "og:site_name", BRAND.name);
    setMeta("property", "og:locale", "en_GB");
    setMeta("property", "og:title", finalTitle);
    setMeta("property", "og:description", description);
    setMeta("property", "og:url", url);
    setMeta("property", "og:image", image);
    setMeta("name", "twitter:card", "summary_large_image");
    setMeta("name", "twitter:title", finalTitle);
    setMeta("name", "twitter:description", description);
    setMeta("name", "twitter:image", image);
    setJsonLd(ld);
  }, [pathname, seo, categories, getCategory, productsInCategory, status]);

  return null;
}
