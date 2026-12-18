import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Download, ExternalLink, LoaderCircle, LogOut, RotateCcw, Save, Search, Upload } from "lucide-react";
import { buttonClasses } from "../../components/ui/button";
import { useMenu } from "../../context/menuStore";
import { formatPrice, menuImage, productImageName, startingPrice, type Product } from "../../data/menu";
import {
  categoryDefaults,
  DEFAULT_DESCRIPTION,
  DEFAULT_OG_IMAGE,
  DESCRIPTION_LIMIT,
  EMPTY_SEO,
  fullTitle,
  PAGE_DEFAULTS,
  setSeoCache,
  SITE_URL,
  TITLE_LIMIT,
  TITLE_SUFFIX,
  type ProductSeo,
  type SeoData,
  type SeoEntry,
} from "../../lib/seo";

const TOKEN_KEY = "paradise-seo-admin";
type Tab = "overview" | "pages" | "categories" | "products" | "site" | "backup";

const readToken = () => {
  try {
    return sessionStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
};

async function api<T>(path: string, init: RequestInit & { token?: string } = {}): Promise<{ ok: true; data: T } | { ok: false; status: number; message: string }> {
  try {
    const res = await fetch(`/seo-api/${path}`, {
      ...init,
      headers: { Accept: "application/json", ...(init.body ? { "Content-Type": "application/json" } : {}), ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}) },
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, data: body as T };
    return { ok: false, status: res.status, message: (body as { message?: string }).message || `The server answered ${res.status}.` };
  } catch {
    return { ok: false, status: 0, message: "Could not reach the server. Check your connection." };
  }
}

/** Characters left before Google cuts the text off. */
function Counter({ value, limit, min = 0 }: { value: string; limit: number; min?: number }) {
  const n = value.length;
  const tone = n > limit ? "text-red-600" : n && n < min ? "text-amber-600" : "text-muted";
  return (
    <span className={`text-[12px] tabular-nums ${tone}`}>
      {n}/{limit}
      {n > limit ? " · too long" : n && n < min ? " · a little short" : ""}
    </span>
  );
}

function GooglePreview({ title, url, description }: { title: string; url: string; description: string }) {
  return (
    <div className="rounded-xl border border-line bg-white p-3 text-left" aria-label="Google search preview">
      <p className="truncate text-[12px] text-[#202124]">{url.replace("https://", "")}</p>
      <p className="mt-0.5 line-clamp-1 text-[17px] leading-snug text-[#1a0dab]">{title}</p>
      <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-[#4d5156]">{description}</p>
    </div>
  );
}

const inputCls = "w-full rounded-lg border border-line bg-white px-3 py-2 text-[14px] text-ink placeholder:text-muted/70 focus:border-brand focus:outline-none";

/** Title + description (+ noindex) editor with live Google preview. */
function EntryEditor({
  heading,
  sub,
  path,
  value,
  defaults,
  seo,
  onChange,
  allowNoindex = true,
}: {
  heading: ReactNode;
  sub?: ReactNode;
  path: string;
  value: SeoEntry;
  defaults: { title: string; description: string; noindex?: boolean };
  seo: SeoData;
  onChange: (e: SeoEntry) => void;
  allowNoindex?: boolean;
}) {
  const title = value.title ?? "";
  const description = value.description ?? "";
  const noindex = value.noindex ?? !!defaults.noindex;
  const changed = value.title !== undefined || value.description !== undefined || value.noindex !== undefined;
  const effectiveTitle = fullTitle(title.trim() || defaults.title, seo);
  return (
    <div className="rounded-2xl border border-line bg-white p-4 md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-[16px] font-bold text-ink">{heading}</h3>
          {sub && <p className="text-[12px] text-muted">{sub}</p>}
        </div>
        <div className="flex items-center gap-2">
          {noindex && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">Hidden from Google</span>}
          {changed && (
            <button type="button" onClick={() => onChange({})} className="inline-flex items-center gap-1 text-[12px] font-semibold text-muted hover:text-brand">
              <RotateCcw size={13} /> Reset to default
            </button>
          )}
        </div>
      </div>
      <div className="mt-3 grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="grid gap-3">
          <label className="grid gap-1">
            <span className="flex justify-between text-[13px] font-semibold text-ink">
              SEO title <Counter value={effectiveTitle} limit={TITLE_LIMIT} min={30} />
            </span>
            <input className={inputCls} value={title} placeholder={defaults.title} onChange={(e) => onChange({ ...value, title: e.target.value })} />
          </label>
          <label className="grid gap-1">
            <span className="flex justify-between text-[13px] font-semibold text-ink">
              Meta description <Counter value={description || defaults.description} limit={DESCRIPTION_LIMIT} min={70} />
            </span>
            <textarea className={`${inputCls} min-h-[84px]`} value={description} placeholder={defaults.description} onChange={(e) => onChange({ ...value, description: e.target.value })} />
          </label>
          {allowNoindex && (
            <label className="flex items-center gap-2 text-[13px] text-ink">
              <input type="checkbox" checked={noindex} onChange={(e) => onChange({ ...value, noindex: e.target.checked })} className="size-4 accent-[var(--color-brand)]" />
              Hide this page from Google (noindex)
            </label>
          )}
          <p className="text-[12px] text-muted">Empty fields use the default shown in grey.</p>
        </div>
        <GooglePreview title={effectiveTitle} url={`${SITE_URL}${path}`} description={description.trim() || defaults.description} />
      </div>
    </div>
  );
}

function ProductRow({ product, value, onChange, categoryName }: { product: Product; value: ProductSeo; onChange: (v: ProductSeo) => void; categoryName: string }) {
  const img = productImageName(product);
  const noPhoto = img.endsWith("logo-512.webp");
  return (
    <div className="grid gap-3 rounded-2xl border border-line bg-white p-4 md:grid-cols-[72px_1fr]">
      <img src={menuImage(img)} alt="" className="size-[72px] rounded-xl bg-mist object-cover" loading="lazy" />
      <div className="grid gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="font-semibold text-ink">
            {product.name} <span className="text-[13px] font-normal text-muted">· {categoryName} · {formatPrice(startingPrice(product))}</span>
          </p>
          <div className="flex gap-1.5">
            {noPhoto && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">No photo in POS</span>}
            {!value.imageAlt && !noPhoto && <span className="rounded-full bg-mist px-2 py-0.5 text-[11px] font-semibold text-muted">Using name as photo text</span>}
          </div>
        </div>
        {product.description && <p className="text-[12px] text-muted">POS description: {product.description}</p>}
        <label className="grid gap-1">
          <span className="flex justify-between text-[12.5px] font-semibold text-ink">
            Photo text (alt) for Google Images <Counter value={value.imageAlt ?? ""} limit={125} />
          </span>
          <input className={inputCls} value={value.imageAlt ?? ""} placeholder={`e.g. ${product.name} from Paradise Grill and Pizza, Slough`} onChange={(e) => onChange({ ...value, imageAlt: e.target.value })} />
        </label>
        <label className="grid gap-1">
          <span className="flex justify-between text-[12.5px] font-semibold text-ink">
            SEO description (Google menu data) <Counter value={value.description ?? ""} limit={300} />
          </span>
          <textarea className={`${inputCls} min-h-[60px]`} value={value.description ?? ""} placeholder={product.description || "Describe the dish: main ingredients, size, spice level."} onChange={(e) => onChange({ ...value, description: e.target.value })} />
        </label>
      </div>
    </div>
  );
}

/** Drops empty fields so "reset" and blank inputs don't save anything. */
function compact(d: SeoData): SeoData {
  const entry = (e: SeoEntry) => {
    const o: SeoEntry = {};
    if (e.title?.trim()) o.title = e.title.trim();
    if (e.description?.trim()) o.description = e.description.trim();
    if (typeof e.noindex === "boolean") o.noindex = e.noindex;
    return o;
  };
  const map = <T extends object>(m: Record<string, T>, f: (v: T) => T) =>
    Object.fromEntries(Object.entries(m).map(([k, v]) => [k, f(v)]).filter(([, v]) => Object.keys(v as object).length));
  const site = Object.fromEntries(Object.entries(d.site).filter(([, v]) => typeof v === "string" && v.trim()).map(([k, v]) => [k, (v as string).trim()]));
  return {
    version: 1,
    site,
    pages: map(d.pages, entry),
    categories: map(d.categories, entry),
    products: map(d.products, (p: ProductSeo) => {
      const o: ProductSeo = {};
      if (p.description?.trim()) o.description = p.description.trim();
      if (p.imageAlt?.trim()) o.imageAlt = p.imageAlt.trim();
      return o;
    }),
  };
}

export function SeoAdminPage() {
  const [token, setToken] = useState(readToken);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<SeoData>(EMPTY_SEO);
  const [draft, setDraft] = useState<SeoData>(EMPTY_SEO);
  const [loaded, setLoaded] = useState(false);
  const [storage, setStorage] = useState<{ persistent: boolean; where: string } | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [q, setQ] = useState("");
  const [catFilter, setCatFilter] = useState("all");
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [page, setPage] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const { categories, products, productsInCategory, getCategory, status } = useMenu();

  useEffect(() => {
    document.title = "SEO Admin | Paradise Grill and Pizza";
    let meta = document.head.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "robots";
      document.head.appendChild(meta);
    }
    meta.content = "noindex, nofollow";
  }, []);

  useEffect(() => {
    if (!token) return;
    let live = true;
    (async () => {
      const check = await api<{ storage: { persistent: boolean; where: string } }>("check", { token });
      if (!live) return;
      if (!check.ok) {
        if (check.status === 401) logout();
        setNotice({ tone: "error", text: check.message });
        return;
      }
      setStorage(check.data.storage);
      const d = await api<SeoData>("data");
      if (!live) return;
      const data = d.ok ? { ...EMPTY_SEO, ...d.data, site: d.data.site ?? {}, pages: d.data.pages ?? {}, categories: d.data.categories ?? {}, products: d.data.products ?? {} } : EMPTY_SEO;
      setSaved(data);
      setDraft(data);
      setLoaded(true);
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const dirty = useMemo(() => JSON.stringify(compact(draft)) !== JSON.stringify(compact(saved)), [draft, saved]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function logout() {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      // ignore
    }
    setToken("");
    setLoaded(false);
  }

  async function login(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setLoginError("");
    const r = await api<{ token: string }>("login", { method: "POST", body: JSON.stringify({ password }) });
    setBusy(false);
    if (!r.ok) return setLoginError(r.message);
    try {
      sessionStorage.setItem(TOKEN_KEY, r.data.token);
    } catch {
      // Storage blocked: stays logged in until the tab closes.
    }
    setPassword("");
    setToken(r.data.token);
  }

  async function save() {
    setBusy(true);
    setNotice(null);
    const body = compact(draft);
    const r = await api<{ updatedAt: string; data: SeoData }>("save", { method: "POST", token, body: JSON.stringify(body) });
    setBusy(false);
    if (!r.ok) {
      if (r.status === 401) logout();
      return setNotice({ tone: "error", text: r.message });
    }
    const data = { ...EMPTY_SEO, ...r.data.data };
    setSaved(data);
    setDraft(data);
    setSeoCache(data);
    setNotice({ tone: "ok", text: "Saved. The website uses the new SEO settings now (Google picks them up on its next visit)." });
  }

  // ----- Health check -----
  const publicPages = PAGE_DEFAULTS.filter((p) => !(draft.pages[p.path]?.noindex ?? p.noindex));
  const issues = useMemo(() => {
    const list: { where: string; text: string; tab: Tab }[] = [];
    const check = (where: string, tab: Tab, title: string, description: string) => {
      const t = fullTitle(title, draft);
      if (t.length > TITLE_LIMIT) list.push({ where, tab, text: `Title is ${t.length} characters (Google shows about ${TITLE_LIMIT}).` });
      if (description.length > DESCRIPTION_LIMIT) list.push({ where, tab, text: `Description is ${description.length} characters (Google shows about ${DESCRIPTION_LIMIT}).` });
      if (description.length < 70) list.push({ where, tab, text: "Description is short. Aim for 120–160 characters." });
    };
    for (const p of publicPages) check(p.label, "pages", draft.pages[p.path]?.title?.trim() || p.title, draft.pages[p.path]?.description?.trim() || p.description);
    for (const c of categories) {
      const d = categoryDefaults(c.name);
      check(`Menu: ${c.name}`, "categories", draft.categories[c.id]?.title?.trim() || d.title, draft.categories[c.id]?.description?.trim() || d.description);
    }
    return list;
  }, [draft, categories, publicPages]);
  const noPhoto = products.filter((p) => productImageName(p).endsWith("logo-512.webp"));
  const altDone = products.filter((p) => draft.products[p.id]?.imageAlt?.trim()).length;
  const descDone = products.filter((p) => draft.products[p.id]?.description?.trim() || p.description).length;

  // ----- Product list -----
  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (catFilter === "all" ? products : productsInCategory(catFilter)).filter(
      (p) => (!term || p.name.toLowerCase().includes(term)) && (!onlyMissing || !draft.products[p.id]?.imageAlt?.trim()),
    );
  }, [products, productsInCategory, catFilter, q, onlyMissing, draft.products]);
  const PER = 20;
  const pageItems = filtered.slice(page * PER, page * PER + PER);
  useEffect(() => setPage(0), [q, catFilter, onlyMissing]);

  function exportBackup() {
    const blob = new Blob([JSON.stringify(compact(draft), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `paradise-seo-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
  function importBackup(file: File) {
    file.text().then((t) => {
      try {
        const d = JSON.parse(t) as SeoData;
        setDraft({ ...EMPTY_SEO, site: d.site ?? {}, pages: d.pages ?? {}, categories: d.categories ?? {}, products: d.products ?? {} });
        setNotice({ tone: "ok", text: "Backup loaded. Check it, then press Save to apply it." });
      } catch {
        setNotice({ tone: "error", text: "That file isn't a valid SEO backup." });
      }
    });
  }

  // ----- Login screen -----
  if (!token) {
    return (
      <main className="grid min-h-svh place-items-center bg-mist px-4">
        <form onSubmit={login} className="w-full max-w-sm rounded-2xl border border-line bg-white p-6 shadow-sm">
          <img src="/images/brand/logo-192.png" alt="" className="mx-auto size-14" />
          <h1 className="mt-3 text-center font-display text-[22px] font-bold text-ink">SEO Admin</h1>
          <p className="mt-1 text-center text-[13px] text-muted">Paradise Grill and Pizza</p>
          <label className="mt-5 grid gap-1 text-[13px] font-semibold text-ink">
            Admin password
            <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} />
          </label>
          {loginError && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-700" role="alert">{loginError}</p>}
          <button type="submit" disabled={busy} className={buttonClasses("primary", "md", "mt-4 w-full disabled:opacity-70")}>
            {busy ? <LoaderCircle size={17} className="animate-spin" /> : null} Log in
          </button>
          <Link to="/" className="mt-3 block text-center text-[13px] text-muted hover:text-brand">Back to the website</Link>
        </form>
      </main>
    );
  }

  const tabs: [Tab, string, number?][] = [
    ["overview", "Overview", issues.length || undefined],
    ["pages", "Website pages"],
    ["categories", "Menu categories"],
    ["products", "Products"],
    ["site", "Site settings"],
    ["backup", "Backup"],
  ];

  return (
    <main className="min-h-svh bg-mist pb-24">
      <header className="sticky top-0 z-30 border-b border-line bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <img src="/images/brand/logo-192.png" alt="" className="size-9" />
            <div>
              <p className="font-display text-[16px] font-bold text-ink">SEO Admin</p>
              <p className="text-[12px] text-muted">
                {saved.updatedAt ? `Last saved ${new Date(saved.updatedAt).toLocaleString("en-GB")}` : "Nothing saved yet: the website uses the defaults"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <a href="/" target="_blank" rel="noopener noreferrer" className={buttonClasses("outlineDark", "sm")}>
              <ExternalLink size={15} /> View site
            </a>
            <button type="button" onClick={save} disabled={!dirty || busy || !loaded} className={buttonClasses("primary", "sm", "disabled:opacity-50")}>
              {busy ? <LoaderCircle size={15} className="animate-spin" /> : <Save size={15} />} {dirty ? "Save changes" : "Saved"}
            </button>
            <button type="button" onClick={logout} aria-label="Log out" className="inline-flex size-9 items-center justify-center rounded-full text-muted hover:bg-mist hover:text-ink">
              <LogOut size={17} />
            </button>
          </div>
        </div>
        <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4" aria-label="Sections">
          {tabs.map(([k, label, badge]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`shrink-0 border-b-2 px-3 py-2.5 text-[14px] font-semibold ${tab === k ? "border-brand text-brand" : "border-transparent text-muted hover:text-ink"}`}
            >
              {label}
              {badge ? <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 text-[11px] text-amber-800">{badge}</span> : null}
            </button>
          ))}
        </nav>
      </header>

      <div className="mx-auto grid max-w-6xl gap-4 px-4 pt-5">
        {notice && (
          <p role="status" className={`flex items-start gap-2 rounded-xl px-4 py-3 text-[14px] ${notice.tone === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>
            {notice.tone === "ok" ? <CheckCircle2 size={18} className="mt-0.5 shrink-0" /> : <AlertTriangle size={18} className="mt-0.5 shrink-0" />}
            {notice.text}
          </p>
        )}
        {storage && !storage.persistent && (
          <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-4 py-3 text-[14px] text-amber-800">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" />
            Settings are stored {storage.where}. Download a backup after making changes, so they can be restored after a redeploy.
          </p>
        )}
        {!loaded && (
          <p className="flex items-center gap-2 text-muted">
            <LoaderCircle size={18} className="animate-spin" /> Loading…
          </p>
        )}

        {loaded && tab === "overview" && (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ["Pages in Google", `${publicPages.length}`, `${PAGE_DEFAULTS.length - publicPages.length} private pages hidden`],
                ["Menu category pages", `${categories.length}`, status === "ready" ? "from the live POS menu" : "menu loading…"],
                ["Products with photo text", `${altDone}/${products.length}`, "add alt text for Google Images"],
                ["Products with a description", `${descDone}/${products.length}`, "POS or SEO description"],
              ].map(([k, v, s]) => (
                <div key={k} className="rounded-2xl border border-line bg-white p-4">
                  <p className="text-[12px] font-semibold tracking-wide text-muted uppercase">{k}</p>
                  <p className="mt-1 font-display text-[26px] font-bold text-ink">{v}</p>
                  <p className="text-[12px] text-muted">{s}</p>
                </div>
              ))}
            </div>
            <section className="rounded-2xl border border-line bg-white p-5">
              <h2 className="font-display text-[18px] font-bold text-ink">Things to improve</h2>
              {issues.length === 0 && noPhoto.length === 0 ? (
                <p className="mt-2 flex items-center gap-2 text-[14px] text-emerald-700">
                  <CheckCircle2 size={17} /> No problems found.
                </p>
              ) : (
                <ul className="mt-3 grid gap-2">
                  {issues.map((i, k) => (
                    <li key={k} className="flex items-start justify-between gap-3 rounded-lg bg-mist px-3 py-2 text-[14px]">
                      <span>
                        <strong className="text-ink">{i.where}:</strong> <span className="text-muted">{i.text}</span>
                      </span>
                      <button type="button" onClick={() => setTab(i.tab)} className="shrink-0 text-[13px] font-semibold text-brand">Fix</button>
                    </li>
                  ))}
                  {noPhoto.length > 0 && (
                    <li className="rounded-lg bg-mist px-3 py-2 text-[14px]">
                      <strong className="text-ink">{noPhoto.length} products have no photo in the POS</strong>{" "}
                      <span className="text-muted">(a stand-in is shown). Real photos help in Google and convert better. Add them in the POS portal: {noPhoto.slice(0, 6).map((p) => p.name).join(", ")}{noPhoto.length > 6 ? "…" : ""}</span>
                    </li>
                  )}
                </ul>
              )}
            </section>
            <section className="rounded-2xl border border-line bg-white p-5 text-[14px] text-muted">
              <h2 className="font-display text-[18px] font-bold text-ink">Done automatically</h2>
              <ul className="mt-2 grid list-disc gap-1 pl-5">
                <li>Unique title, description and canonical link on every page and every menu category.</li>
                <li>Restaurant details (address, phone, hours, cuisine) for Google on the home page.</li>
                <li>Full menu with prices as Google menu data on the menu pages.</li>
                <li>
                  Sitemap with every page and category: <a href="/sitemap.xml" target="_blank" rel="noopener noreferrer" className="text-brand">/sitemap.xml</a>. Submit it once in Google Search Console.
                </li>
                <li>Private pages (cart, checkout, account, this admin) are hidden from Google.</li>
              </ul>
            </section>
          </>
        )}

        {loaded && tab === "pages" &&
          PAGE_DEFAULTS.map((p) => (
            <EntryEditor
              key={p.path}
              heading={p.label}
              sub={p.noindex ? `${p.path} · private page` : p.path}
              path={p.path}
              value={draft.pages[p.path] ?? {}}
              defaults={p}
              seo={draft}
              onChange={(e) => setDraft((d) => ({ ...d, pages: { ...d.pages, [p.path]: e } }))}
            />
          ))}

        {loaded && tab === "categories" && (
          <>
            {status !== "ready" && <p className="text-muted">Loading the menu from the POS…</p>}
            {categories.map((c) => (
              <EntryEditor
                key={c.id}
                heading={c.name}
                sub={`/menu/${c.id} · ${productsInCategory(c.id).length} products`}
                path={`/menu/${c.id}`}
                value={draft.categories[c.id] ?? {}}
                defaults={categoryDefaults(c.name)}
                seo={draft}
                onChange={(e) => setDraft((d) => ({ ...d, categories: { ...d.categories, [c.id]: e } }))}
              />
            ))}
          </>
        )}

        {loaded && tab === "products" && (
          <>
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-white p-3">
              <label className="relative min-w-[220px] flex-1">
                <Search size={16} className="absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
                <input className={`${inputCls} pl-9`} placeholder="Search products" value={q} onChange={(e) => setQ(e.target.value)} />
              </label>
              <select className="rounded-lg border border-line bg-white px-3 py-2 text-[14px] text-ink focus:border-brand focus:outline-none" value={catFilter} onChange={(e) => setCatFilter(e.target.value)} aria-label="Category">
                <option value="all">All categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <label className="flex items-center gap-2 text-[13px] text-ink">
                <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} className="size-4 accent-[var(--color-brand)]" />
                Only without photo text
              </label>
              <span className="text-[13px] text-muted">{filtered.length} products</span>
            </div>
            {pageItems.map((p) => (
              <ProductRow
                key={p.id}
                product={p}
                categoryName={getCategory(p.category)?.name ?? ""}
                value={draft.products[p.id] ?? {}}
                onChange={(v) => setDraft((d) => ({ ...d, products: { ...d.products, [p.id]: v } }))}
              />
            ))}
            {filtered.length > PER && (
              <div className="flex items-center justify-center gap-3 py-2">
                <button type="button" disabled={page === 0} onClick={() => setPage((n) => n - 1)} className={buttonClasses("outlineDark", "sm", "disabled:opacity-40")}>Previous</button>
                <span className="text-[13px] text-muted">
                  Page {page + 1} of {Math.ceil(filtered.length / PER)}
                </span>
                <button type="button" disabled={(page + 1) * PER >= filtered.length} onClick={() => setPage((n) => n + 1)} className={buttonClasses("outlineDark", "sm", "disabled:opacity-40")}>Next</button>
              </div>
            )}
          </>
        )}

        {loaded && tab === "site" && (
          <section className="grid gap-4 rounded-2xl border border-line bg-white p-5">
            <label className="grid gap-1">
              <span className="text-[13px] font-semibold text-ink">Title ending (added to page titles that don't already name the restaurant)</span>
              <input className={inputCls} value={draft.site.titleSuffix ?? ""} placeholder={TITLE_SUFFIX} onChange={(e) => setDraft((d) => ({ ...d, site: { ...d.site, titleSuffix: e.target.value } }))} />
            </label>
            <label className="grid gap-1">
              <span className="flex justify-between text-[13px] font-semibold text-ink">
                Fallback description <Counter value={draft.site.defaultDescription ?? ""} limit={DESCRIPTION_LIMIT} />
              </span>
              <textarea className={`${inputCls} min-h-[72px]`} value={draft.site.defaultDescription ?? ""} placeholder={DEFAULT_DESCRIPTION} onChange={(e) => setDraft((d) => ({ ...d, site: { ...d.site, defaultDescription: e.target.value } }))} />
            </label>
            <label className="grid gap-1">
              <span className="text-[13px] font-semibold text-ink">Share image (shown when a link is shared on WhatsApp, Facebook…)</span>
              <input className={inputCls} value={draft.site.ogImage ?? ""} placeholder={DEFAULT_OG_IMAGE} onChange={(e) => setDraft((d) => ({ ...d, site: { ...d.site, ogImage: e.target.value } }))} />
              <span className="text-[12px] text-muted">A path on this site (starting with /) or a full https:// link. Best size: 1200 × 630.</span>
            </label>
            <img src={draft.site.ogImage?.trim() || DEFAULT_OG_IMAGE} alt="Share image preview" className="max-h-48 w-auto rounded-xl border border-line object-cover" />
          </section>
        )}

        {loaded && tab === "backup" && (
          <section className="grid gap-3 rounded-2xl border border-line bg-white p-5 text-[14px] text-muted">
            <p>Download a copy of all SEO settings, or load a copy you downloaded earlier.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={exportBackup} className={buttonClasses("outlineDark", "md")}>
                <Download size={16} /> Download backup
              </button>
              <button type="button" onClick={() => fileRef.current?.click()} className={buttonClasses("outlineDark", "md")}>
                <Upload size={16} /> Load backup
              </button>
              <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && importBackup(e.target.files[0])} />
            </div>
          </section>
        )}
      </div>

      {dirty && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
            <p className="text-[14px] font-semibold text-ink">You have unsaved changes</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setDraft(saved)} className={buttonClasses("outlineDark", "sm")}>Discard</button>
              <button type="button" onClick={save} disabled={busy} className={buttonClasses("primary", "sm", "disabled:opacity-60")}>
                {busy ? <LoaderCircle size={15} className="animate-spin" /> : <Save size={15} />} Save changes
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

export default SeoAdminPage;
