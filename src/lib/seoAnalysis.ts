/**
 * Content checks for the SEO admin: score, keyword density, readability, duplicates, internal links and
 * keyword cannibalisation. Everything runs in the browser on the admin's own settings; nothing is sent anywhere.
 */
import { DESCRIPTION_LIMIT, TITLE_LIMIT, type ResolvedSeo } from "./seo";

export type Severity = "error" | "warning" | "tip";
export interface Finding {
  severity: Severity;
  text: string;
}

const words = (s: string) => s.toLowerCase().match(/[a-z0-9£']+/g) ?? [];
export const wordCount = (s: string) => words(s).length;

/** How often the keyword phrase appears per 100 words. */
export function keywordDensity(text: string, keyword: string) {
  const kw = words(keyword);
  const w = words(text);
  if (!kw.length || !w.length) return { count: 0, density: 0 };
  let count = 0;
  for (let i = 0; i + kw.length <= w.length; i++) if (kw.every((k, j) => w[i + j] === k)) count++;
  return { count, density: Math.round(((count * kw.length) / w.length) * 1000) / 10 };
}

const syllables = (word: string) => {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (w.length <= 3) return 1;
  const groups = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "").match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups?.length ?? 1);
};

/** Flesch reading ease (higher is easier; 60+ is plain English). */
export function readability(text: string) {
  const sentences = Math.max(1, (text.match(/[.!?]+(\s|$)/g) ?? []).length);
  const w = text.match(/[A-Za-z']+/g) ?? [];
  if (w.length < 20) return null;
  const syl = w.reduce((n, x) => n + syllables(x), 0);
  const score = Math.round(206.835 - 1.015 * (w.length / sentences) - 84.6 * (syl / w.length));
  const label = score >= 70 ? "Easy to read" : score >= 60 ? "Plain English" : score >= 50 ? "Fairly difficult" : "Difficult";
  return { score: Math.max(0, Math.min(100, score)), label };
}

/** Word-overlap similarity (0–1) of two texts, using 3-word phrases. */
export function similarity(a: string, b: string) {
  const sh = (s: string) => {
    const w = words(s);
    const out = new Set<string>();
    for (let i = 0; i + 2 < w.length; i++) out.add(`${w[i]} ${w[i + 1]} ${w[i + 2]}`);
    return out;
  };
  const x = sh(a), y = sh(b);
  if (!x.size || !y.size) return 0;
  let inter = 0;
  x.forEach((s) => y.has(s) && inter++);
  return inter / (x.size + y.size - inter);
}

/** Checks one page or category. */
export function analyse(r: ResolvedSeo): { score: number; findings: Finding[] } {
  const f: Finding[] = [];
  const e = r.entry;
  const kw = e.focusKeyword?.trim().toLowerCase() ?? "";
  if (r.fullTitle.length > TITLE_LIMIT) f.push({ severity: "warning", text: `Title is ${r.fullTitle.length} characters; Google shows about ${TITLE_LIMIT}.` });
  if (r.fullTitle.length < 30) f.push({ severity: "warning", text: "Title is short. Use 30–60 characters." });
  if (r.description.length > DESCRIPTION_LIMIT) f.push({ severity: "warning", text: `Description is ${r.description.length} characters; Google shows about ${DESCRIPTION_LIMIT}.` });
  if (r.description.length < 70) f.push({ severity: "warning", text: "Description is short. Aim for 120–160 characters." });
  if (r.noindex) return { score: 100, findings: [{ severity: "tip", text: "Hidden from Google, so it isn't scored." }] };
  if (!kw) f.push({ severity: "error", text: "No focus keyword. Choose the main phrase people search for, e.g. \"pizza delivery Slough\"." });
  else {
    if (!r.fullTitle.toLowerCase().includes(kw)) f.push({ severity: "warning", text: "Focus keyword isn't in the title." });
    if (!r.description.toLowerCase().includes(kw)) f.push({ severity: "warning", text: "Focus keyword isn't in the description." });
    const content = `${e.contentTitle ?? ""} ${e.content ?? ""}`;
    if (content.trim()) {
      const d = keywordDensity(content, kw);
      if (d.count === 0) f.push({ severity: "warning", text: "Focus keyword isn't used in the page text." });
      else if (d.density > 3) f.push({ severity: "warning", text: `Focus keyword density is ${d.density}%. Above 3% can look like keyword stuffing.` });
    }
  }
  const wc = wordCount(e.content ?? "");
  if (!e.content?.trim()) f.push({ severity: "tip", text: "No SEO text. A short paragraph (150+ words) about this page helps Google understand it." });
  else if (wc < 150) f.push({ severity: "tip", text: `SEO text is ${wc} words. 150–300 words works well.` });
  const rd = readability(e.content ?? "");
  if (rd && rd.score < 50) f.push({ severity: "tip", text: `Text is hard to read (score ${rd.score}). Use shorter sentences and simpler words.` });
  if (!e.faqs?.length) f.push({ severity: "tip", text: "No FAQs. Two or three common questions can appear as rich results in Google." });
  const weights = { error: 25, warning: 10, tip: 4 };
  const score = Math.max(0, 100 - f.reduce((n, x) => n + weights[x.severity], 0));
  return { score, findings: f };
}

/** Focus keywords used by more than one page (they compete with each other in Google). */
export function cannibalisation(items: ResolvedSeo[]) {
  const map = new Map<string, ResolvedSeo[]>();
  for (const r of items) {
    const k = r.entry.focusKeyword?.trim().toLowerCase();
    if (!k || r.noindex) continue;
    map.set(k, [...(map.get(k) ?? []), r]);
  }
  return [...map.entries()].filter(([, v]) => v.length > 1).map(([keyword, pages]) => ({ keyword, pages }));
}

/** Pages with the same title or description, or very similar SEO text. */
export function duplicates(items: ResolvedSeo[]) {
  const out: { a: ResolvedSeo; b: ResolvedSeo; what: string }[] = [];
  const live = items.filter((r) => !r.noindex);
  for (let i = 0; i < live.length; i++)
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i], b = live[j];
      if (a.fullTitle.toLowerCase() === b.fullTitle.toLowerCase()) out.push({ a, b, what: "same title" });
      if (a.description.toLowerCase() === b.description.toLowerCase()) out.push({ a, b, what: "same description" });
      const s = similarity(a.entry.content ?? "", b.entry.content ?? "");
      if (s > 0.5) out.push({ a, b, what: `${Math.round(s * 100)}% similar SEO text` });
    }
  return out;
}

/** Other pages worth linking to from this text: ones whose focus keyword or name appears in it. */
export function internalLinkSuggestions(text: string, self: ResolvedSeo, items: ResolvedSeo[]) {
  const t = text.toLowerCase();
  return items
    .filter((r) => r.path !== self.path && !r.noindex)
    .map((r) => ({ r, hit: [r.entry.focusKeyword?.trim(), r.label].find((k) => k && k.length > 3 && t.includes(k.toLowerCase())) }))
    .filter((x) => x.hit)
    .slice(0, 8);
}
