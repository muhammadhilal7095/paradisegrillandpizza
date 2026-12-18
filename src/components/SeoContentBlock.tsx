import { useLocation } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import { useCurrentSeo } from "./SeoManager";

/**
 * The SEO text and FAQ the admin wrote for this page, shown above the footer. Google only counts FAQ data
 * when the questions are visible on the page, so the FAQ is always shown with it.
 */
export function SeoContentBlock() {
  const { pathname } = useLocation();
  const r = useCurrentSeo();
  const e = r?.entry;
  if (!r || !e || (!e.content?.trim() && !e.faqs?.length) || pathname.startsWith("/checkout") || pathname === "/cart") return null;
  const paragraphs = (e.content ?? "").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);

  return (
    <section aria-labelledby="seo-content-title" className="border-t border-line bg-mist">
      <div className="mx-auto max-w-3xl px-4 py-12 md:px-6 md:py-16">
        {(e.contentTitle || paragraphs.length > 0) && (
          <h2 id="seo-content-title" className="font-display text-[24px] font-bold text-ink md:text-[28px]">
            {e.contentTitle || r.title}
          </h2>
        )}
        {paragraphs.map((p, i) => (
          <p key={i} className="mt-4 text-[15px] leading-relaxed whitespace-pre-line text-soft">
            {p}
          </p>
        ))}
        {e.faqs?.length ? (
          <div className={paragraphs.length ? "mt-10" : ""}>
            <h2 className="font-display text-[22px] font-bold text-ink">Frequently Asked Questions</h2>
            <div className="mt-4 grid gap-3">
              {e.faqs.map(([q, a], i) => (
                <details key={i} className="group rounded-xl border border-line bg-white px-4 py-3">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-semibold text-ink">
                    {q}
                    <ChevronDown size={18} className="shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
                  </summary>
                  <p className="mt-2 text-[14px] leading-relaxed whitespace-pre-line text-muted">{a}</p>
                </details>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
