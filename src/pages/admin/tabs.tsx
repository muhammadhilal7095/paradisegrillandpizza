/** The sections of the SEO admin portal. */
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ExternalLink, LoaderCircle, Search, Trash2 } from "lucide-react";
import { buttonClasses } from "../../components/ui/button";
import type { MenuCategory, Product } from "../../data/menu";
import { formatPrice, menuImage, productImageName, startingPrice } from "../../data/menu";
import { analyse, cannibalisation, duplicates, type Finding } from "../../lib/seoAnalysis";
import {
  absUrl,
  CHANGE_FREQS,
  DEFAULT_DESCRIPTION,
  DEFAULT_OG_IMAGE,
  DESCRIPTION_LIMIT,
  PAGE_DEFAULTS,
  SEO_DEFAULTS,
  SITE_URL,
  TITLE_SUFFIX,
  categoryDefaults,
  type ChangeFreq,
  type ProductSeo,
  type Redirect,
  type ResolvedSeo,
  type SeoData,
  type SeoEntry,
  type SiteSeo,
} from "../../lib/seo";
import { EntryEditor } from "./EntryEditor";
import { Area, Badge, Card, Counter, Field, inputCls, ScoreRing, scoreTone, selectCls, Text, Toggle } from "./adminUi";

export type Tab = "dashboard" | "pages" | "keywords" | "schema" | "technical" | "images" | "advanced" | "analytics" | "backup";

export interface TabProps {
  draft: SeoData;
  setDraft: (f: (d: SeoData) => SeoData) => void;
  items: ResolvedSeo[];
  token: string;
  categories: MenuCategory[];
  products: Product[];
  productsInCategory: (id: string) => Product[];
  go: (t: Tab, focus?: string) => void;
  focus?: string;
}

const setSite = (p: TabProps, patch: Partial<SiteSeo>) => p.setDraft((d) => ({ ...d, site: { ...d.site, ...patch } }));
const setEntry = (p: TabProps, r: ResolvedSeo, e: SeoEntry) =>
  p.setDraft((d) => (r.kind === "page" ? { ...d, pages: { ...d.pages, [r.key]: e } } : { ...d, categories: { ...d.categories, [r.key]: e } }));

// ---------------- Dashboard ----------------

interface CheckResult {
  what: string;
  url: string;
  ok: boolean;
  status: string;
}

async function runSiteCheck(p: TabProps): Promise<CheckResult[]> {
  const out: CheckResult[] = [];
  const get = async (what: string, url: string, expect = 200) => {
    try {
      const r = await fetch(url, { redirect: "manual", cache: "no-store" });
      const status = r.type === "opaqueredirect" ? 301 : r.status;
      out.push({ what, url, ok: status === expect || (expect === 200 && status === 200), status: String(status) });
    } catch {
      out.push({ what, url, ok: false, status: "no answer" });
    }
  };
  for (const r of p.items.filter((x) => !x.noindex)) await get(`Page: ${r.label}`, r.path);
  await get("Sitemap", "/sitemap.xml");
  await get("robots.txt", "/robots.txt");
  for (const rd of p.draft.redirects) {
    if (rd.to.startsWith("/")) await get(`Redirect target of ${rd.from}`, rd.to);
  }
  // A few photos at a time (POS photos can be over 1 MB each), with one retry, so a busy connection isn't reported as broken.
  const queue = [...new Set(p.products.map((x) => productImageName(x)).filter((u) => /^https?:/.test(u)))];
  const loads = (src: string) =>
    new Promise<boolean>((done) => {
      const img = new Image();
      const timer = window.setTimeout(() => done(false), 30_000);
      img.onload = () => (window.clearTimeout(timer), done(true));
      img.onerror = () => (window.clearTimeout(timer), done(false));
      img.src = src;
    });
  const worker = async () => {
    for (let src = queue.shift(); src; src = queue.shift()) {
      if (!(await loads(src)) && !(await loads(src))) out.push({ what: "Product photo", url: src, ok: false, status: "broken" });
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return out;
}

export function DashboardTab(p: TabProps) {
  const [check, setCheck] = useState<CheckResult[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [notFound, setNotFound] = useState<number | null>(null);
  useEffect(() => {
    fetch("/seo-api/notfound", { headers: { Authorization: `Bearer ${p.token}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setNotFound(j?.items?.length ?? 0))
      .catch(() => setNotFound(null));
  }, [p.token]);

  const live = p.items.filter((r) => !r.noindex);
  const results = live.map((r) => ({ r, ...analyse(r) }));
  const avg = results.length ? Math.round(results.reduce((n, x) => n + x.score, 0) / results.length) : 0;
  const all: (Finding & { r: ResolvedSeo })[] = results.flatMap((x) => x.findings.map((f) => ({ ...f, r: x.r })));
  const errors = all.filter((f) => f.severity === "error");
  const warnings = all.filter((f) => f.severity === "warning");
  const noCustomTitle = live.filter((r) => !r.entry.title?.trim());
  const noCustomDesc = live.filter((r) => !r.entry.description?.trim());
  const missingAlt = p.products.filter((x) => !p.draft.products[x.id]?.imageAlt?.trim());
  const cannibal = cannibalisation(p.items);
  const dupes = duplicates(p.items);
  const broken = check?.filter((c) => !c.ok) ?? [];
  // The same problem on many pages becomes one row listing the pages.
  const grouped: { text: string; severity: Finding["severity"]; pages: ResolvedSeo[] }[] = [];
  for (const f of [...errors, ...warnings]) {
    const g = grouped.find((x) => x.text === f.text);
    if (g) g.pages.push(f.r);
    else grouped.push({ text: f.text, severity: f.severity, pages: [f.r] });
  }

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <Card>
          <div className="flex flex-col items-center gap-2 py-2 text-center">
            <ScoreRing score={avg} size={120} />
            <p className="font-display text-[17px] font-bold text-ink">Overall SEO score</p>
            <p className="text-[13px] text-muted">Average of {live.length} pages Google can see</p>
          </div>
        </Card>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {(
            [
              ["Website pages", p.items.length, `${p.items.length - live.length} private / hidden`],
              ["Pages in Google (indexable)", live.length, "in the sitemap"],
              ["Errors", errors.length, "missing focus keywords and other must-fixes"],
              ["Warnings", warnings.length, "lengths, keyword placement"],
              ["Without custom title", noCustomTitle.length, "using the built-in default"],
              ["Without custom description", noCustomDesc.length, "using the built-in default"],
              ["Photos without alt text", missingAlt.length, `of ${p.products.length} products`],
              ["404 errors logged", notFound ?? "–", "pages visitors couldn't find"],
            ] as [string, number | string, string][]
          ).map(([k, v, s]) => (
            <div key={k} className="rounded-2xl border border-line bg-white p-4">
              <p className="text-[11.5px] font-semibold tracking-wide text-muted uppercase">{k}</p>
              <p className="mt-1 font-display text-[26px] font-bold text-ink">{v}</p>
              <p className="text-[12px] text-muted">{s}</p>
            </div>
          ))}
        </div>
      </div>

      <Card
        title="Broken links & site check"
        sub="Checks every page in Google, the sitemap, robots.txt, redirect targets and all product photos."
        right={
          <button type="button" onClick={async () => { setChecking(true); setCheck(await runSiteCheck(p)); setChecking(false); }} disabled={checking} className={buttonClasses("outlineDark", "sm", "disabled:opacity-60")}>
            {checking ? <LoaderCircle size={15} className="animate-spin" /> : null} {checking ? "Checking…" : check ? "Check again" : "Run check"}
          </button>
        }
      >
        {!check && <p className="text-[14px] text-muted">Not run yet.</p>}
        {check && broken.length === 0 && (
          <p className="flex items-center gap-2 text-[14px] text-emerald-700">
            <CheckCircle2 size={17} /> {check.length} checks, no broken links.
          </p>
        )}
        {broken.length > 0 && (
          <ul className="grid gap-1.5 text-[13px]">
            {broken.map((b, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 rounded-lg bg-red-50 px-3 py-2">
                <Badge tone="red">{b.status}</Badge> <strong className="text-ink">{b.what}</strong>
                <a href={b.url} target="_blank" rel="noopener noreferrer" className="break-all text-red-700 underline">{b.url}</a>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="SEO health report" sub="Everything to fix, most important first. Click a page to open it.">
        {errors.length + warnings.length + cannibal.length + dupes.length === 0 ? (
          <p className="flex items-center gap-2 text-[14px] text-emerald-700">
            <CheckCircle2 size={17} /> No errors or warnings.
          </p>
        ) : (
          <ul className="grid gap-1.5 text-[13px]">
            {cannibal.map((c) => (
              <li key={c.keyword} className="flex flex-wrap items-start gap-2 rounded-lg bg-red-50 px-3 py-2">
                <Badge tone="red">Cannibalisation</Badge>
                <span>
                  "{c.keyword}" is the focus keyword of {c.pages.map((x) => x.label).join(", ")}. Give each page its own keyword.
                </span>
              </li>
            ))}
            {dupes.map((d, i) => (
              <li key={i} className="flex flex-wrap items-start gap-2 rounded-lg bg-amber-50 px-3 py-2">
                <Badge tone="amber">Duplicate</Badge>
                <span>
                  {d.a.label} and {d.b.label}: {d.what}.
                </span>
              </li>
            ))}
            {grouped.map((g) => (
              <li key={g.text} className="flex items-start justify-between gap-3 rounded-lg bg-mist px-3 py-2">
                <span className="grid gap-1">
                  <span className="flex flex-wrap items-start gap-2">
                    <Badge tone={g.severity === "error" ? "red" : "amber"}>{g.severity === "error" ? "Error" : "Warning"}</Badge>
                    {g.pages.length === 1 && <strong className="text-ink">{g.pages[0].label}:</strong>}
                    <span className="text-soft">{g.text}</span>
                  </span>
                  {g.pages.length > 1 && (
                    <span className="flex flex-wrap gap-x-2 gap-y-0.5 text-[12.5px]">
                      <span className="text-muted">{g.pages.length} pages:</span>
                      {g.pages.map((r) => (
                        <button key={r.path} type="button" onClick={() => p.go("pages", r.path)} className="font-semibold text-brand hover:underline">{r.label}</button>
                      ))}
                    </span>
                  )}
                </span>
                {g.pages.length === 1 && (
                  <button type="button" onClick={() => p.go("pages", g.pages[0].path)} className="shrink-0 text-[13px] font-semibold text-brand">Fix</button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Page scores">
        <ul className="grid gap-1 text-[14px] sm:grid-cols-2">
          {results
            .sort((a, b) => a.score - b.score)
            .map(({ r, score }) => (
              <li key={r.path}>
                <button type="button" onClick={() => p.go("pages", r.path)} className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-mist">
                  <span className="truncate text-ink">{r.label}</span>
                  <Badge tone={scoreTone(score)}>{score}</Badge>
                </button>
              </li>
            ))}
        </ul>
      </Card>
    </div>
  );
}

// ---------------- Pages & categories ----------------

export function PagesTab(p: TabProps) {
  const [sel, setSel] = useState(p.focus ?? "/");
  const [q, setQ] = useState("");
  useEffect(() => {
    if (p.focus) setSel(p.focus);
  }, [p.focus]);
  const r = p.items.find((x) => x.path === sel) ?? p.items[0];
  const list = p.items.filter((x) => !q || x.label.toLowerCase().includes(q.toLowerCase()));
  const def = r?.kind === "page" ? PAGE_DEFAULTS.find((x) => x.path === r.path) : undefined;
  const defaults = r?.kind === "page" && def ? def : r ? { ...categoryDefaults(r.label, p.draft), priority: p.draft.site.sitemap?.categoryPriority ?? SEO_DEFAULTS.sitemap.categoryPriority, changefreq: p.draft.site.sitemap?.categoryChangefreq ?? SEO_DEFAULTS.sitemap.categoryChangefreq } : { title: "", description: "" };
  const group = (kind: "page" | "category", label: string) => {
    const g = list.filter((x) => x.kind === kind);
    return g.length ? (
      <div>
        <p className="px-2 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">{label}</p>
        {g.map((x) => {
          const s = analyse(x).score;
          return (
            <button key={x.path} type="button" onClick={() => setSel(x.path)} className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[14px] ${x.path === sel ? "bg-blush text-brand-dark" : "text-ink hover:bg-mist"}`}>
              <span className="truncate">{x.label}</span>
              {x.noindex ? <Badge tone="grey">hidden</Badge> : <Badge tone={scoreTone(s)}>{s}</Badge>}
            </button>
          );
        })}
      </div>
    ) : null;
  };
  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
      <select className={`${selectCls} w-full lg:hidden`} value={sel} onChange={(e) => setSel(e.target.value)} aria-label="Page">
        <optgroup label="Website pages">
          {p.items.filter((x) => x.kind === "page").map((x) => (
            <option key={x.path} value={x.path}>{x.label} {x.noindex ? "(hidden)" : `· ${analyse(x).score}`}</option>
          ))}
        </optgroup>
        <optgroup label="Menu categories">
          {p.items.filter((x) => x.kind === "category").map((x) => (
            <option key={x.path} value={x.path}>{x.label} {x.noindex ? "(hidden)" : `· ${analyse(x).score}`}</option>
          ))}
        </optgroup>
      </select>
      <div className="hidden h-fit rounded-2xl border border-line bg-white p-2 lg:sticky lg:top-32 lg:block">
        <label className="relative block p-1">
          <Search size={15} className="absolute top-1/2 left-3.5 -translate-y-1/2 text-muted" />
          <input className={`${inputCls} pl-8`} placeholder="Find a page" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <div className="max-h-[70vh] overflow-y-auto">
          {group("page", "Website pages")}
          {group("category", "Menu categories")}
        </div>
      </div>
      {r && <EntryEditor key={r.path} r={r} all={p.items} defaults={defaults} onChange={(e) => setEntry(p, r, e)} />}
    </div>
  );
}

// ---------------- Keywords ----------------

export function KeywordsTab(p: TabProps) {
  const cannibal = cannibalisation(p.items);
  const live = p.items.filter((r) => !r.noindex);
  return (
    <div className="grid gap-4">
      <Card title="Keyword map" sub="One focus keyword per page. Edit them here or in Page SEO.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-[13px]">
            <thead className="text-[11.5px] tracking-wide text-muted uppercase">
              <tr>
                <th className="py-2 pr-3">Page</th>
                <th className="py-2 pr-3">Focus keyword</th>
                <th className="py-2 pr-3">Secondary keywords</th>
                <th className="py-2 pr-3">In title</th>
                <th className="py-2 pr-3">In description</th>
                <th className="py-2">In text</th>
              </tr>
            </thead>
            <tbody>
              {live.map((r) => {
                const kw = r.entry.focusKeyword?.trim().toLowerCase() ?? "";
                const yes = (s: string) => (kw ? s.toLowerCase().includes(kw) ? <Badge tone="green">Yes</Badge> : <Badge tone="amber">No</Badge> : <span className="text-muted">–</span>);
                return (
                  <tr key={r.path} className="border-t border-line align-top">
                    <td className="py-2 pr-3">
                      <button type="button" className="font-semibold text-ink hover:text-brand" onClick={() => p.go("pages", r.path)}>{r.label}</button>
                      <p className="text-[12px] text-muted">{r.path}</p>
                    </td>
                    <td className="py-2 pr-3">
                      <input className={inputCls} value={r.entry.focusKeyword ?? ""} placeholder="Add keyword" onChange={(e) => setEntry(p, r, { ...r.entry, focusKeyword: e.target.value })} />
                    </td>
                    <td className="py-2 pr-3">
                      <input className={inputCls} value={r.entry.keywords ?? ""} placeholder="comma, separated" onChange={(e) => setEntry(p, r, { ...r.entry, keywords: e.target.value })} />
                    </td>
                    <td className="py-2 pr-3">{yes(r.fullTitle)}</td>
                    <td className="py-2 pr-3">{yes(r.description)}</td>
                    <td className="py-2">{yes(r.entry.content ?? "")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Keyword cannibalisation" sub="Pages competing for the same focus keyword.">
        {cannibal.length === 0 ? (
          <p className="flex items-center gap-2 text-[14px] text-emerald-700">
            <CheckCircle2 size={17} /> No conflicts.
          </p>
        ) : (
          <ul className="grid gap-1.5 text-[14px]">
            {cannibal.map((c) => (
              <li key={c.keyword} className="rounded-lg bg-red-50 px-3 py-2">
                <strong>"{c.keyword}"</strong> is used by {c.pages.map((x) => x.label).join(", ")}.
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Keyword research, positions, search volume, difficulty & competitors">
        <ul className="grid list-disc gap-1.5 pl-5 text-[14px] text-soft">
          <li>
            <strong>Positions, clicks and impressions</strong> for your keywords come from Google Search Console. They appear in SEO Analytics once Search Console is connected.
          </li>
          <li>
            <strong>Search volume, keyword difficulty, keyword research and competitor keywords</strong> need a paid keyword data service (for example DataForSEO, Semrush or Ahrefs). Google doesn't provide these for free. Ask your developer to connect one if you want them inside this portal.
          </li>
          <li>
            Free option today: use{" "}
            <a className="text-brand underline" href="https://ads.google.com/home/tools/keyword-planner/" target="_blank" rel="noopener noreferrer">Google Keyword Planner</a> for search volumes, then add the best phrases as focus keywords above.
          </li>
        </ul>
      </Card>
    </div>
  );
}

// ---------------- Schema ----------------

export function SchemaTab(p: TabProps) {
  const s = p.draft.site;
  const sc = { ...SEO_DEFAULTS.schema, ...s.schema };
  const setSc = (patch: Partial<NonNullable<SiteSeo["schema"]>>) => setSite(p, { schema: { ...s.schema, ...patch } });
  const faqPages = p.items.filter((r) => r.entry.faqs?.length);
  const servicePages = p.items.filter((r) => r.entry.schemaService);
  const types: [string, string, string][] = [
    ["Organization / Local Business (Restaurant)", "Home page", "On"],
    ["Website", "Home page", s.websiteSchema === false ? "Off" : "On"],
    ["Product (menu items with prices)", "Menu and every category page", "On (as MenuItem, Google's format for restaurant menus)"],
    ["Breadcrumb", "Every page except home", s.breadcrumbs === false ? "Off" : "On"],
    ["FAQ", faqPages.length ? faqPages.map((r) => r.label).join(", ") : "No pages yet", faqPages.length ? "On" : "Add FAQs in Page SEO"],
    ["Service", servicePages.length ? servicePages.map((r) => r.label).join(", ") : "No pages yet", servicePages.length ? "On" : "Tick 'Service schema' in Page SEO"],
    ["Article", "–", "Not used: the site has no blog articles"],
  ];
  return (
    <div className="grid gap-4">
      <Card title="Structured data on your site" sub="Google uses this to show rich results (opening hours, menu, FAQs, breadcrumbs).">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-[13px]">
            <thead className="text-[11.5px] tracking-wide text-muted uppercase">
              <tr>
                <th className="py-2 pr-3">Schema type</th>
                <th className="py-2 pr-3">Where</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {types.map(([t, w, st]) => (
                <tr key={t} className="border-t border-line">
                  <td className="py-2 pr-3 font-semibold text-ink">{t}</td>
                  <td className="py-2 pr-3 text-soft">{w}</td>
                  <td className="py-2">{st.startsWith("On") ? <Badge tone="green">{st}</Badge> : <Badge tone="grey">{st}</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex flex-wrap gap-4">
          <Toggle checked={s.websiteSchema !== false} onChange={(v) => setSite(p, { websiteSchema: v })} label="Website schema" />
          <Toggle checked={s.breadcrumbs !== false} onChange={(v) => setSite(p, { breadcrumbs: v })} label="Breadcrumb schema" />
        </div>
        <p className="mt-3 text-[13px] text-muted">
          Test any page with{" "}
          <a className="text-brand underline" href={`https://search.google.com/test/rich-results?url=${encodeURIComponent(SITE_URL + "/")}`} target="_blank" rel="noopener noreferrer">Google's Rich Results Test</a>.
        </p>
      </Card>
      <Card title="Restaurant (Organization / Local Business) details">
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Business name"><Text value={s.schema?.name} placeholder={sc.name} onChange={(v) => setSc({ name: v })} /></Field>
          <Field label="Legal name (optional)"><Text value={s.schema?.legalName} placeholder="e.g. Paradise Grill and Pizza Ltd" onChange={(v) => setSc({ legalName: v })} /></Field>
          <Field label="Logo" hint="Path or https:// link, at least 112 × 112."><Text value={s.schema?.logo} placeholder={sc.logo} onChange={(v) => setSc({ logo: v })} /></Field>
          <Field label="Price range"><Text value={s.schema?.priceRange} placeholder={sc.priceRange} onChange={(v) => setSc({ priceRange: v })} /></Field>
          <Field label="Cuisines" hint="Comma separated."><Text value={s.schema?.cuisines} placeholder={sc.cuisines} onChange={(v) => setSc({ cuisines: v })} /></Field>
          <Field label="Opened (year or date)"><Text value={s.schema?.foundingDate} placeholder="e.g. 2024" onChange={(v) => setSc({ foundingDate: v })} /></Field>
        </div>
        <div className="mt-3 grid gap-3">
          <Field label="Short business description" counter={<Counter value={s.schema?.description ?? ""} limit={300} />}><Area value={s.schema?.description} placeholder="Local takeaway on Bath Road, Slough…" onChange={(v) => setSc({ description: v })} /></Field>
          <Field label="Other profiles (sameAs)" hint="One https:// link per line, e.g. your Google Business Profile, Tripadvisor, Just Eat. Instagram, Facebook and TikTok are added automatically.">
            <Area mono value={s.schema?.sameAs} placeholder="https://g.page/…" onChange={(v) => setSc({ sameAs: v })} />
          </Field>
        </div>
        <p className="mt-3 text-[13px] text-muted">Address, phone, opening hours and map location are taken from the website's contact details.</p>
      </Card>
    </div>
  );
}

// ---------------- Technical ----------------

function RedirectsCard(p: TabProps) {
  const list = p.draft.redirects;
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [code, setCode] = useState<301 | 302>(301);
  const [err, setErr] = useState("");
  const add = () => {
    const f = from.trim(), t = to.trim();
    if (!/^\/\S*$/.test(f)) return setErr("'From' must start with / (for example /old-menu).");
    if (!/^(\/\S*|https:\/\/\S+)$/.test(t)) return setErr("'To' must start with / or https://");
    if (f.toLowerCase() === t.toLowerCase()) return setErr("A page can't redirect to itself.");
    if (list.some((r) => r.from.toLowerCase() === f.toLowerCase())) return setErr("There's already a redirect from that address.");
    p.setDraft((d) => ({ ...d, redirects: [...d.redirects, { from: f, to: t, code }] }));
    setFrom("");
    setTo("");
    setErr("");
  };
  useEffect(() => {
    if (p.focus?.startsWith("redirect:")) setFrom(p.focus.slice(9));
  }, [p.focus]);
  return (
    <Card title="301 redirect manager" sub="Send an old or wrong address to the right page. Works on the live site after saving.">
      <div className="grid gap-2 md:grid-cols-[1fr_1fr_160px_auto]">
        <input className={inputCls} placeholder="From, e.g. /old-page" value={from} onChange={(e) => setFrom(e.target.value)} />
        <input className={inputCls} placeholder="To, e.g. /menu" value={to} onChange={(e) => setTo(e.target.value)} />
        <select className={selectCls} value={code} onChange={(e) => setCode(Number(e.target.value) as 301 | 302)}>
          <option value={301}>301 permanent</option>
          <option value={302}>302 temporary</option>
        </select>
        <button type="button" onClick={add} className={buttonClasses("primary", "sm")}>Add</button>
      </div>
      {err && <p className="mt-2 text-[13px] text-red-600">{err}</p>}
      {list.length > 0 && (
        <ul className="mt-3 grid gap-1.5 text-[13px]">
          {list.map((r: Redirect, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2 rounded-lg bg-mist px-3 py-2">
              <Badge tone="blue">{r.code}</Badge>
              <code className="break-all">{r.from}</code> → <code className="break-all">{r.to}</code>
              <a href={r.from} target="_blank" rel="noopener noreferrer" className="ml-auto text-muted hover:text-brand" aria-label="Test"><ExternalLink size={14} /></a>
              <button type="button" onClick={() => p.setDraft((d) => ({ ...d, redirects: d.redirects.filter((_, j) => j !== i) }))} className="text-red-600" aria-label="Remove">
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function NotFoundCard(p: TabProps) {
  const [items, setItems] = useState<{ path: string; count: number; last: string; referrer?: string }[] | null>(null);
  const load = () =>
    fetch("/seo-api/notfound", { headers: { Authorization: `Bearer ${p.token}` } })
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((j) => setItems(j.items ?? []))
      .catch(() => setItems([]));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const clear = async () => {
    await fetch("/seo-api/notfound", { method: "DELETE", headers: { Authorization: `Bearer ${p.token}` } });
    void load();
  };
  const redirected = new Set(p.draft.redirects.map((r) => r.from.toLowerCase()));
  return (
    <Card title="404 error monitor" sub="Addresses visitors tried that don't exist. Redirect them to a real page." right={items?.length ? <button type="button" onClick={clear} className="text-[13px] font-semibold text-muted hover:text-red-600">Clear list</button> : null}>
      {!items && <p className="text-[14px] text-muted">Loading…</p>}
      {items?.length === 0 && <p className="text-[14px] text-muted">No 404 errors logged.</p>}
      {items && items.length > 0 && (
        <ul className="grid gap-1.5 text-[13px]">
          {items.map((it) => (
            <li key={it.path} className="flex flex-wrap items-center gap-2 rounded-lg bg-mist px-3 py-2">
              <Badge tone="red">{it.count}×</Badge>
              <code className="break-all">{it.path}</code>
              <span className="text-muted">last {new Date(it.last).toLocaleString("en-GB")}</span>
              {redirected.has(it.path.toLowerCase()) ? (
                <Badge tone="green">Redirected</Badge>
              ) : (
                <button type="button" onClick={() => p.go("technical", `redirect:${it.path}`)} className="ml-auto text-[13px] font-semibold text-brand">Add redirect</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function TechnicalTab(p: TabProps) {
  const s = p.draft.site;
  const [robotsPreview, setRobotsPreview] = useState<string | null>(null);
  return (
    <div className="grid gap-4">
      <Card
        title="XML sitemap"
        sub="Updated automatically with every page and menu category Google can see."
        right={
          <a href="/sitemap.xml" target="_blank" rel="noopener noreferrer" className={buttonClasses("outlineDark", "sm")}>
            <ExternalLink size={14} /> View sitemap
          </a>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Menu categories: priority" hint="0.0 – 1.0">
            <input type="number" min={0} max={1} step={0.1} className={inputCls} value={s.sitemap?.categoryPriority ?? SEO_DEFAULTS.sitemap.categoryPriority} onChange={(e) => setSite(p, { sitemap: { ...s.sitemap, categoryPriority: Number(e.target.value) } })} />
          </Field>
          <Field label="Menu categories: change frequency">
            <select className={selectCls} value={s.sitemap?.categoryChangefreq ?? SEO_DEFAULTS.sitemap.categoryChangefreq} onChange={(e) => setSite(p, { sitemap: { ...s.sitemap, categoryChangefreq: e.target.value as ChangeFreq } })}>
              {CHANGE_FREQS.map((f) => (
                <option key={f} value={f}>{f}</option>
              ))}
            </select>
          </Field>
        </div>
        <p className="mt-2 text-[13px] text-muted">Each page's own priority and frequency can be set in Page SEO → Advanced. Submit the sitemap once in Google Search Console and Bing Webmaster Tools.</p>
      </Card>

      <Card title="robots.txt editor" sub="Tells search engines which parts of the site to skip.">
        <Area mono rows={10} value={s.robotsTxt} placeholder={SEO_DEFAULTS.robotsTxt} onChange={(v) => setSite(p, { robotsTxt: v })} />
        <div className="mt-2 flex flex-wrap items-center gap-3 text-[13px]">
          {s.robotsTxt && (
            <button type="button" onClick={() => setSite(p, { robotsTxt: undefined })} className="font-semibold text-muted hover:text-brand">Reset to default</button>
          )}
          <button type="button" onClick={() => fetch("/robots.txt", { cache: "no-store" }).then((r) => r.text()).then(setRobotsPreview)} className="font-semibold text-brand">Show what's live now</button>
          {!/sitemap:/i.test(s.robotsTxt || SEO_DEFAULTS.robotsTxt) && <span className="text-amber-700">Tip: keep the "Sitemap:" line.</span>}
          {/disallow:\s*\/\s*$/im.test(s.robotsTxt ?? "") && <span className="font-semibold text-red-600">Warning: "Disallow: /" blocks your whole site from Google.</span>}
        </div>
        {robotsPreview !== null && <pre className="mt-2 overflow-x-auto rounded-lg bg-mist p-3 text-[12px]">{robotsPreview}</pre>}
      </Card>

      <Card title="Canonical URLs" sub="The address Google should treat as the main copy of each page. Override in Page SEO → Advanced.">
        <ul className="grid gap-1 text-[13px]">
          {p.items.filter((r) => !r.noindex).map((r) => (
            <li key={r.path} className="flex flex-wrap items-center gap-2">
              <span className="w-44 shrink-0 font-semibold text-ink">{r.label}</span>
              <code className="break-all text-soft">{r.canonical}</code>
              {r.entry.canonical && <Badge tone="amber">custom</Badge>}
            </li>
          ))}
        </ul>
      </Card>

      <RedirectsCard {...p} />
      <NotFoundCard {...p} />

      <Card title="Breadcrumbs, hreflang & images">
        <div className="grid gap-3">
          <Toggle checked={s.breadcrumbs !== false} onChange={(v) => setSite(p, { breadcrumbs: v })} label="Breadcrumb data for Google" hint="Shows the page path (Home › Menu › Pizza) in search results." />
          <Toggle checked={!!s.hreflangEnabled} onChange={(v) => setSite(p, { hreflangEnabled: v })} label="Hreflang tags" hint="Tells Google which language and country each page is for. Useful mainly for multi-language sites." />
          {s.hreflangEnabled && (
            <Field label="Language and region" hint="e.g. en-GB for English (UK).">
              <Text value={s.hreflang} placeholder={SEO_DEFAULTS.hreflang} onChange={(v) => setSite(p, { hreflang: v })} />
            </Field>
          )}
          <Toggle checked={s.lazyImages !== false} onChange={(v) => setSite(p, { lazyImages: v })} label="Lazy-load product photos" hint="Photos load as visitors scroll, which makes pages faster. Recommended." />
        </div>
      </Card>
    </div>
  );
}

// ---------------- Images ----------------

export function ImagesTab(p: TabProps) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [missing, setMissing] = useState(false);
  const [page, setPage] = useState(0);
  const filtered = useMemo(
    () => (cat === "all" ? p.products : p.productsInCategory(cat)).filter((x) => (!q || x.name.toLowerCase().includes(q.toLowerCase())) && (!missing || !p.draft.products[x.id]?.imageAlt?.trim())),
    [p.products, p.productsInCategory, cat, q, missing, p.draft.products],
  );
  useEffect(() => setPage(0), [q, cat, missing]);
  const PER = 20;
  const setProd = (id: string, v: ProductSeo) => p.setDraft((d) => ({ ...d, products: { ...d.products, [id]: v } }));
  const done = p.products.filter((x) => p.draft.products[x.id]?.imageAlt?.trim()).length;
  const noPhoto = p.products.filter((x) => productImageName(x).endsWith("logo-512.webp"));
  return (
    <div className="grid gap-4">
      <Card title="Image SEO" sub="Alt text describes a photo for Google Images and screen readers; the title shows when someone hovers over it.">
        <div className="grid gap-3 sm:grid-cols-3">
          <p className="rounded-xl bg-mist p-3 text-[13px]">
            <strong className="block font-display text-[22px] text-ink">{done}/{p.products.length}</strong> photos with alt text
          </p>
          <p className="rounded-xl bg-mist p-3 text-[13px]">
            <strong className="block font-display text-[22px] text-ink">{p.products.length - done}</strong> missing alt text
          </p>
          <p className="rounded-xl bg-mist p-3 text-[13px]">
            <strong className="block font-display text-[22px] text-ink">{noPhoto.length}</strong> products without a photo in the POS
          </p>
        </div>
        <p className="mt-3 text-[13px] text-muted">
          Compression and WebP: the website's own images are already WebP. Product photos come from your POS; upload them there as WebP or JPG under 200 KB, about 1080 × 1080, for the fastest pages.
          Lazy loading is in Technical SEO.
        </p>
      </Card>
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-white p-3">
        <label className="relative min-w-[220px] flex-1">
          <Search size={16} className="absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
          <input className={`${inputCls} pl-9`} placeholder="Search products" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <select className={selectCls} value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category">
          <option value="all">All categories</option>
          {p.categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <Toggle checked={missing} onChange={setMissing} label="Only missing alt text" />
        <span className="text-[13px] text-muted">{filtered.length} products</span>
      </div>
      {filtered.slice(page * PER, page * PER + PER).map((x) => {
        const v = p.draft.products[x.id] ?? {};
        const img = productImageName(x);
        return (
          <div key={x.id} className="grid gap-3 rounded-2xl border border-line bg-white p-4 md:grid-cols-[80px_1fr]">
            <img src={menuImage(img)} alt="" className="size-20 rounded-xl bg-mist object-cover" loading="lazy" />
            <div className="grid gap-2">
              <p className="font-semibold text-ink">
                {x.name} <span className="text-[13px] font-normal text-muted">· {formatPrice(startingPrice(x))}</span>
                {!v.imageAlt && <span className="ml-2"><Badge tone="amber">No alt text</Badge></span>}
              </p>
              <div className="grid gap-2 md:grid-cols-2">
                <Field label="Alt text" counter={<Counter value={v.imageAlt ?? ""} limit={125} />}>
                  <Text value={v.imageAlt} placeholder={`${x.name} from Paradise Grill & Pizza, Slough`} onChange={(t) => setProd(x.id, { ...v, imageAlt: t })} />
                </Field>
                <Field label="Image title">
                  <Text value={v.imageTitle} placeholder={x.name} onChange={(t) => setProd(x.id, { ...v, imageTitle: t })} />
                </Field>
              </div>
              <Field label="SEO description (Google menu data)" counter={<Counter value={v.description ?? ""} limit={300} />} hint={x.description ? `POS description: ${x.description}` : undefined}>
                <Area rows={2} value={v.description} placeholder={x.description || "Main ingredients, size, spice level."} onChange={(t) => setProd(x.id, { ...v, description: t })} />
              </Field>
            </div>
          </div>
        );
      })}
      {filtered.length > PER && (
        <div className="flex items-center justify-center gap-3">
          <button type="button" disabled={page === 0} onClick={() => setPage((n) => n - 1)} className={buttonClasses("outlineDark", "sm", "disabled:opacity-40")}>Previous</button>
          <span className="text-[13px] text-muted">Page {page + 1} of {Math.ceil(filtered.length / PER)}</span>
          <button type="button" disabled={(page + 1) * PER >= filtered.length} onClick={() => setPage((n) => n + 1)} className={buttonClasses("outlineDark", "sm", "disabled:opacity-40")}>Next</button>
        </div>
      )}
    </div>
  );
}

// ---------------- Advanced ----------------

export function AdvancedTab(p: TabProps) {
  const s = p.draft.site;
  const t = s.templates ?? {};
  const sample = categoryDefaults("Pizza", p.draft);
  return (
    <div className="grid gap-4">
      <Card title="Search engine verification" sub="Paste only the code from the meta tag, e.g. for content=&quot;abc123&quot; paste abc123.">
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Google verification code" hint="Your site is already verified with an HTML file; add a code here only if Google asks for one.">
            <Text mono value={s.googleVerification} onChange={(v) => setSite(p, { googleVerification: v })} />
          </Field>
          <Field label="Bing verification code" hint="From Bing Webmaster Tools (msvalidate.01).">
            <Text mono value={s.bingVerification} onChange={(v) => setSite(p, { bingVerification: v })} />
          </Field>
        </div>
      </Card>
      <Card title="Default SEO templates" sub="Used for every menu category page without its own title or description. {name} becomes the category name, {name_lower} the same in lower case.">
        <div className="grid gap-3">
          <Field label="Category title template"><Text value={t.categoryTitle} placeholder={SEO_DEFAULTS.templates.categoryTitle} onChange={(v) => setSite(p, { templates: { ...t, categoryTitle: v } })} /></Field>
          <Field label="Category description template"><Area value={t.categoryDescription} placeholder={SEO_DEFAULTS.templates.categoryDescription} onChange={(v) => setSite(p, { templates: { ...t, categoryDescription: v } })} /></Field>
          <p className="rounded-lg bg-mist px-3 py-2 text-[13px] text-soft">
            Example for "Pizza": <strong>{sample.title}</strong> · {sample.description}
          </p>
          <Field label="Title ending" hint="Added to titles that don't already name the restaurant."><Text value={s.titleSuffix} placeholder={TITLE_SUFFIX} onChange={(v) => setSite(p, { titleSuffix: v })} /></Field>
          <Field label="Fallback description" counter={<Counter value={s.defaultDescription ?? ""} limit={DESCRIPTION_LIMIT} />}><Area value={s.defaultDescription} placeholder={DEFAULT_DESCRIPTION} onChange={(v) => setSite(p, { defaultDescription: v })} /></Field>
        </div>
      </Card>
      <Card title="Social media metadata">
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Default share image" hint="Used when a page has none of its own. 1200 × 630 works best."><Text value={s.ogImage} placeholder={DEFAULT_OG_IMAGE} onChange={(v) => setSite(p, { ogImage: v })} /></Field>
          <img src={absUrl(s.ogImage || DEFAULT_OG_IMAGE)} alt="Share image preview" className="max-h-40 w-full rounded-xl border border-line object-cover" />
          <Field label="X (Twitter) username"><Text value={s.twitterHandle} placeholder="@yourhandle" onChange={(v) => setSite(p, { twitterHandle: v })} /></Field>
          <Field label="Facebook App ID (optional)"><Text value={s.facebookAppId} onChange={(v) => setSite(p, { facebookAppId: v })} /></Field>
        </div>
      </Card>
      <Card title="Custom header & footer code" sub="Added to every page on the live site (not the admin). For tracking or chat tools from services you trust.">
        <p className="mb-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-800">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" /> Code here runs on every page. A mistake can break the site or slow it down. Google Tag Manager and Google Ads are already installed with cookie consent; don't add them again.
        </p>
        <div className="grid gap-3">
          <Field label="Header code (inside <head>)"><Area mono rows={5} value={s.headScripts} placeholder="<script>…</script>" onChange={(v) => setSite(p, { headScripts: v })} /></Field>
          <Field label="Footer code (before </body>)"><Area mono rows={5} value={s.footerScripts} placeholder="<script>…</script>" onChange={(v) => setSite(p, { footerScripts: v })} /></Field>
        </div>
      </Card>
    </div>
  );
}

// ---------------- Analytics ----------------

export function AnalyticsTab() {
  return (
    <div className="grid gap-4">
      <Card title="SEO analytics" sub="Clicks, impressions, average position, CTR, organic traffic, top pages and top keywords.">
        <p className="text-[14px] text-soft">These numbers come from Google Search Console and Google Analytics 4. They need a one-time connection by your developer before they appear here:</p>
        <ol className="mt-2 grid list-decimal gap-1.5 pl-5 text-[14px] text-soft">
          <li>Create a free Google Cloud service account with the Search Console API and Analytics Data API turned on.</li>
          <li>In Search Console, add the service account's email as a user of paradisegap.co.uk.</li>
          <li>In GA4, add the same email as a Viewer of your property.</li>
          <li>Add its key and your GA4 property ID to Hostinger's environment variables, then ask your developer to switch on this section.</li>
        </ol>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Google Search Console" sub="Clicks, impressions, CTR, average position, top queries and pages.">
          <Badge tone="grey">Not connected</Badge>
          <a className={buttonClasses("outlineDark", "sm", "mt-3")} href="https://search.google.com/search-console?resource_id=https%3A%2F%2Fparadisegap.co.uk%2F" target="_blank" rel="noopener noreferrer">
            <ExternalLink size={14} /> Open Search Console
          </a>
        </Card>
        <Card title="Google Analytics 4" sub="Organic traffic, landing pages and conversions.">
          <Badge tone="grey">Not connected</Badge>
          <a className={buttonClasses("outlineDark", "sm", "mt-3")} href="https://analytics.google.com/" target="_blank" rel="noopener noreferrer">
            <ExternalLink size={14} /> Open Google Analytics
          </a>
        </Card>
      </div>
    </div>
  );
}
