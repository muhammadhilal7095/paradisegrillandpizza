import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Download, ExternalLink, LoaderCircle, LogOut, Save, Upload } from "lucide-react";
import { buttonClasses } from "../../components/ui/button";
import { useMenu } from "../../context/menuStore";
import { EMPTY_SEO, normaliseSeo, PAGE_DEFAULTS, resolveCategory, resolvePage, setSeoCache, type SeoData, type SeoEntry } from "../../lib/seo";
import { analyse } from "../../lib/seoAnalysis";
import { Card, inputCls } from "./adminUi";
import { AdvancedTab, AnalyticsTab, DashboardTab, ImagesTab, KeywordsTab, PagesTab, SchemaTab, TechnicalTab, type Tab, type TabProps } from "./tabs";

const TOKEN_KEY = "paradise-seo-admin";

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
      cache: "no-store",
      headers: { Accept: "application/json", ...(init.body ? { "Content-Type": "application/json" } : {}), ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}) },
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, data: body as T };
    return { ok: false, status: res.status, message: (body as { message?: string }).message || `The server answered ${res.status}.` };
  } catch {
    return { ok: false, status: 0, message: "Could not reach the server. Check your connection." };
  }
}

/** Drops empty strings, empty objects and empty lists so blank inputs and "reset" don't save anything. */
function prune(v: unknown): unknown {
  if (typeof v === "string") return v.trim() ? v.trim() : undefined;
  if (Array.isArray(v)) {
    const a = v.map(prune).filter((x) => x !== undefined);
    return a.length ? a : undefined;
  }
  if (v && typeof v === "object") {
    const o = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, prune(x)]).filter(([, x]) => x !== undefined));
    return Object.keys(o).length ? o : undefined;
  }
  return v ?? undefined;
}

function compact(d: SeoData): SeoData {
  // FAQ rows need both halves; drop half-filled ones before pruning.
  const entry = (e: SeoEntry): SeoEntry => ({ ...e, faqs: e.faqs?.filter(([q, a]) => q.trim() && a.trim()) });
  const map = (m: Record<string, SeoEntry>) => Object.fromEntries(Object.entries(m).map(([k, e]) => [k, entry(e)]));
  return {
    version: 2,
    site: (prune(d.site) as SeoData["site"]) ?? {},
    pages: (prune(map(d.pages)) as SeoData["pages"]) ?? {},
    categories: (prune(map(d.categories)) as SeoData["categories"]) ?? {},
    products: (prune(d.products) as SeoData["products"]) ?? {},
    redirects: d.redirects.filter((r) => r.from.trim() && r.to.trim()),
  };
}

export function SeoAdminPage() {
  const [token, setToken] = useState(readToken);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<SeoData>(EMPTY_SEO);
  const [draft, setDraftState] = useState<SeoData>(EMPTY_SEO);
  const [loaded, setLoaded] = useState(false);
  const [storage, setStorage] = useState<{ persistent: boolean; where: string } | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [tab, setTab] = useState<Tab>("dashboard");
  const [focus, setFocus] = useState<string | undefined>();
  const fileRef = useRef<HTMLInputElement>(null);
  const { categories, products, productsInCategory } = useMenu();
  const setDraft = useCallback((f: (d: SeoData) => SeoData) => setDraftState(f), []);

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
      // Logged in: the full copy, including custom scripts.
      const d = await api<unknown>("data", { token });
      if (!live) return;
      const data = d.ok ? normaliseSeo(d.data) : EMPTY_SEO;
      setSaved(data);
      setDraftState(data);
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
    const r = await api<{ updatedAt: string; data: unknown }>("save", { method: "POST", token, body: JSON.stringify(compact(draft)) });
    setBusy(false);
    if (!r.ok) {
      if (r.status === 401) logout();
      return setNotice({ tone: "error", text: r.message });
    }
    const data = normaliseSeo(r.data.data);
    setSaved(data);
    setDraftState(data);
    setSeoCache(data);
    setNotice({ tone: "ok", text: "Saved. The website uses the new SEO settings now (Google picks them up on its next visit)." });
  }

  const items = useMemo(
    () => [...PAGE_DEFAULTS.map((p) => resolvePage(p, draft)), ...categories.map((c) => resolveCategory(c.id, c.name, draft))],
    [draft, categories],
  );
  const errorCount = useMemo(() => items.filter((r) => !r.noindex).reduce((n, r) => n + analyse(r).findings.filter((f) => f.severity === "error").length, 0), [items]);

  const go = useCallback((t: Tab, f?: string) => {
    setTab(t);
    setFocus(f);
    window.scrollTo({ top: 0 });
  }, []);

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
        setDraftState(normaliseSeo(JSON.parse(t)));
        setNotice({ tone: "ok", text: "Backup loaded. Check it, then press Save to apply it." });
      } catch {
        setNotice({ tone: "error", text: "That file isn't a valid SEO backup." });
      }
    });
  }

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
    ["dashboard", "Dashboard", errorCount || undefined],
    ["pages", "Page SEO"],
    ["keywords", "Keywords"],
    ["schema", "Schema"],
    ["technical", "Technical SEO"],
    ["images", "Image SEO"],
    ["advanced", "Advanced"],
    ["analytics", "Analytics"],
    ["backup", "Backup"],
  ];
  const props: TabProps = { draft, setDraft, items, token, categories, products, productsInCategory, go, focus };

  return (
    <main className="min-h-svh bg-mist pb-24">
      <header className="sticky top-0 z-30 border-b border-line bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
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
        <nav className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4" aria-label="Sections">
          {tabs.map(([k, label, badge]) => (
            <button
              key={k}
              type="button"
              onClick={() => go(k)}
              className={`shrink-0 border-b-2 px-3 py-2.5 text-[14px] font-semibold ${tab === k ? "border-brand text-brand" : "border-transparent text-muted hover:text-ink"}`}
            >
              {label}
              {badge ? <span className="ml-1.5 rounded-full bg-red-100 px-1.5 text-[11px] text-red-700">{badge}</span> : null}
            </button>
          ))}
        </nav>
      </header>

      <div className="mx-auto grid max-w-7xl gap-4 px-4 pt-5">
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

        {loaded && tab === "dashboard" && <DashboardTab {...props} />}
        {loaded && tab === "pages" && <PagesTab {...props} />}
        {loaded && tab === "keywords" && <KeywordsTab {...props} />}
        {loaded && tab === "schema" && <SchemaTab {...props} />}
        {loaded && tab === "technical" && <TechnicalTab {...props} />}
        {loaded && tab === "images" && <ImagesTab {...props} />}
        {loaded && tab === "advanced" && <AdvancedTab {...props} />}
        {loaded && tab === "analytics" && <AnalyticsTab />}
        {loaded && tab === "backup" && (
          <Card title="Backup" sub="Download a copy of all SEO settings, or load a copy you downloaded earlier.">
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={exportBackup} className={buttonClasses("outlineDark", "md")}>
                <Download size={16} /> Download backup
              </button>
              <button type="button" onClick={() => fileRef.current?.click()} className={buttonClasses("outlineDark", "md")}>
                <Upload size={16} /> Load backup
              </button>
              <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && importBackup(e.target.files[0])} />
            </div>
          </Card>
        )}
      </div>

      {dirty && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
            <p className="text-[14px] font-semibold text-ink">You have unsaved changes</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setDraftState(saved)} className={buttonClasses("outlineDark", "sm")}>Discard</button>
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
