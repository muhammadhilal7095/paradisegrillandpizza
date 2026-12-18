/** Full SEO editor for one page or menu category. */
import { RotateCcw } from "lucide-react";
import { analyse, internalLinkSuggestions, keywordDensity, readability, similarity, wordCount } from "../../lib/seoAnalysis";
import { CHANGE_FREQS, DESCRIPTION_LIMIT, SITE_URL, TITLE_LIMIT, type ChangeFreq, type ResolvedSeo, type SeoEntry } from "../../lib/seo";
import { Area, Badge, Counter, Field, Fold, GooglePreview, PairsEditor, ScoreRing, selectCls, SocialPreview, Text, Toggle } from "./adminUi";

export function EntryEditor({
  r,
  all,
  onChange,
  defaults,
}: {
  r: ResolvedSeo;
  all: ResolvedSeo[];
  onChange: (e: SeoEntry) => void;
  defaults: { title: string; description: string; noindex?: boolean; priority?: number; changefreq?: string };
}) {
  const e = r.entry;
  const set = (patch: Partial<SeoEntry>) => onChange({ ...e, ...patch });
  const { score, findings } = analyse(r);
  const content = e.content ?? "";
  const kw = e.focusKeyword?.trim() ?? "";
  const density = kw ? keywordDensity(content, kw) : null;
  const read = readability(content);
  const links = internalLinkSuggestions(content, r, all);
  const dupes = all.filter((x) => x.path !== r.path && content.trim() && similarity(content, x.entry.content ?? "") > 0.4);
  const changed = Object.keys(e).length > 0;

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-line bg-white p-4">
        <ScoreRing score={score} size={72} />
        <div className="min-w-0 flex-1">
          <p className="font-display text-[18px] font-bold text-ink">{r.label}</p>
          <a href={r.path} target="_blank" rel="noopener noreferrer" className="text-[13px] text-brand hover:underline">
            {SITE_URL.replace("https://", "")}
            {r.path}
          </a>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {r.noindex && <Badge tone="amber">Hidden from Google</Badge>}
            {r.nofollow && <Badge tone="amber">nofollow</Badge>}
            {kw && <Badge tone="blue">Focus: {kw}</Badge>}
          </div>
        </div>
        {changed && (
          <button type="button" onClick={() => onChange({})} className="inline-flex items-center gap-1 text-[13px] font-semibold text-muted hover:text-brand">
            <RotateCcw size={14} /> Reset all to default
          </button>
        )}
      </div>

      {findings.length > 0 && (
        <ul className="grid gap-1.5 rounded-2xl border border-line bg-white p-4 text-[13px]">
          {findings.map((f, i) => (
            <li key={i} className="flex items-start gap-2">
              <Badge tone={f.severity === "error" ? "red" : f.severity === "warning" ? "amber" : "grey"}>{f.severity === "error" ? "Error" : f.severity === "warning" ? "Warning" : "Tip"}</Badge>
              <span className="text-soft">{f.text}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-3 rounded-2xl border border-line bg-white p-4">
        <Fold title="Title & description" open>
          <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
            <div className="grid gap-3">
              <Field label="SEO title" counter={<Counter value={r.fullTitle} limit={TITLE_LIMIT} min={30} />} hint="Empty uses the default shown in grey.">
                <Text value={e.title} placeholder={defaults.title} onChange={(v) => set({ title: v })} />
              </Field>
              <Field label="Meta description" counter={<Counter value={e.description || defaults.description} limit={DESCRIPTION_LIMIT} min={70} />}>
                <Area value={e.description} placeholder={defaults.description} onChange={(v) => set({ description: v })} />
              </Field>
            </div>
            <GooglePreview title={r.fullTitle} url={r.canonical} description={r.description} />
          </div>
        </Fold>

        <Fold title="Keywords" open={!kw}>
          <Field label="Focus keyword" hint='The main phrase people search for, e.g. "pizza delivery Slough". Use it in the title, description and text.'>
            <Text value={e.focusKeyword} placeholder="e.g. peri peri chicken Slough" onChange={(v) => set({ focusKeyword: v })} />
          </Field>
          <Field label="Secondary keywords" hint="Related phrases, separated by commas.">
            <Text value={e.keywords} placeholder="e.g. chicken takeaway Slough, peri peri wings" onChange={(v) => set({ keywords: v })} />
          </Field>
        </Fold>

        <Fold title="Page text & FAQ" badge={e.content || e.faqs?.length ? <Badge tone="green">Added</Badge> : undefined}>
          <p className="text-[13px] text-muted">Shown near the bottom of this page. Helpful, original text about this page is one of the strongest signals for Google.</p>
          <Field label="Heading">
            <Text value={e.contentTitle} placeholder={r.title} onChange={(v) => set({ contentTitle: v })} />
          </Field>
          <Field label="Text" hint="Separate paragraphs with an empty line.">
            <Area rows={8} value={e.content} placeholder="Write about this page: what you offer, what makes it special, where you deliver…" onChange={(v) => set({ content: v })} />
          </Field>
          <div className="grid gap-2 rounded-xl bg-mist p-3 text-[13px] sm:grid-cols-3">
            <p>
              <strong className="text-ink">{wordCount(content)}</strong> <span className="text-muted">words (150–300 is good)</span>
            </p>
            <p>
              <strong className="text-ink">{density ? `${density.density}%` : "–"}</strong> <span className="text-muted">focus keyword density{density ? ` (${density.count}×)` : ""}; aim 0.5–2.5%</span>
            </p>
            <p>
              <strong className="text-ink">{read ? read.score : "–"}</strong> <span className="text-muted">{read ? `readability: ${read.label}` : "readability (needs 20+ words)"}</span>
            </p>
          </div>
          {links.length > 0 && (
            <div className="text-[13px]">
              <p className="font-semibold text-ink">Internal link ideas</p>
              <p className="text-muted">Your text mentions these pages. Linking to them from this page helps Google and visitors:</p>
              <ul className="mt-1 flex flex-wrap gap-1.5">
                {links.map(({ r: x, hit }) => (
                  <li key={x.path}>
                    <Badge tone="blue">
                      "{hit}" → {x.path}
                    </Badge>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {dupes.length > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-800">This text is very similar to: {dupes.map((d) => d.label).join(", ")}. Google prefers unique text on each page.</p>}
          <div>
            <p className="text-[13px] font-semibold text-ink">FAQ</p>
            <p className="mb-2 text-[12px] text-muted">Shown on the page and sent to Google as FAQ data.</p>
            <PairsEditor value={e.faqs} onChange={(faqs) => set({ faqs })} />
          </div>
        </Fold>

        <Fold title="Social sharing (Open Graph)">
          <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
            <div className="grid gap-3">
              <Field label="Share title" counter={<Counter value={e.ogTitle ?? ""} limit={90} />}>
                <Text value={e.ogTitle} placeholder={r.fullTitle} onChange={(v) => set({ ogTitle: v })} />
              </Field>
              <Field label="Share description" counter={<Counter value={e.ogDescription ?? ""} limit={200} />}>
                <Area value={e.ogDescription} placeholder={r.description} onChange={(v) => set({ ogDescription: v })} />
              </Field>
              <Field label="Share image" hint="A path on this site (/images/…) or a full https:// link. Best size 1200 × 630.">
                <Text value={e.ogImage} placeholder="Uses the site's share image" onChange={(v) => set({ ogImage: v })} />
              </Field>
            </div>
            <SocialPreview title={r.ogTitle} description={r.ogDescription} image={r.ogImage} url={r.canonical} />
          </div>
        </Fold>

        <Fold title="Advanced (URL, canonical, robots, sitemap, scripts)">
          <Field label="URL" hint="Page addresses are fixed by the website (menu categories follow their POS name). To move a page, add a 301 redirect in Technical SEO → Redirects.">
            <input className="w-full rounded-lg border border-line bg-mist px-3 py-2 text-[14px] text-muted" value={`${SITE_URL}${r.path}`} readOnly />
          </Field>
          <Field label="Canonical URL" hint="Only change this if another page should rank instead of this one.">
            <Text value={e.canonical} placeholder={`${SITE_URL}${r.path}`} onChange={(v) => set({ canonical: v })} />
          </Field>
          <Toggle checked={r.noindex} onChange={(v) => set({ noindex: v })} label="Hide this page from Google (noindex)" />
          <Toggle checked={!!e.nofollow} onChange={(v) => set({ nofollow: v })} label="Tell Google not to follow links on this page (nofollow)" />
          <Toggle checked={!!e.schemaService} onChange={(v) => set({ schemaService: v })} label="Describe this page to Google as a service (Service schema)" />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Sitemap priority" hint="0.0 – 1.0">
              <input type="number" min={0} max={1} step={0.1} className="w-full rounded-lg border border-line px-3 py-2 text-[14px]" value={e.priority ?? defaults.priority ?? ""} onChange={(ev) => set({ priority: ev.target.value === "" ? undefined : Number(ev.target.value) })} />
            </Field>
            <Field label="Change frequency">
              <select className={selectCls} value={e.changefreq ?? defaults.changefreq ?? ""} onChange={(ev) => set({ changefreq: (ev.target.value || undefined) as ChangeFreq | undefined })}>
                <option value="">Default</option>
                {CHANGE_FREQS.map((f) => (
                  <option key={f} value={f}>{f}</option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Custom header code for this page" hint="Added to this page's <head> on the live site, e.g. a conversion tag. Only paste code from services you trust.">
            <Area mono rows={4} value={e.headScripts} placeholder="<script>…</script>" onChange={(v) => set({ headScripts: v })} />
          </Field>
        </Fold>
      </div>
    </div>
  );
}
