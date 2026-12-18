/** Shared building blocks for the SEO admin portal. */
import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

export const inputCls = "w-full rounded-lg border border-line bg-white px-3 py-2 text-[14px] text-ink placeholder:text-muted/70 focus:border-brand focus:outline-none";
export const monoCls = `${inputCls} font-mono text-[12.5px]`;
export const selectCls = "rounded-lg border border-line bg-white px-3 py-2 text-[14px] text-ink focus:border-brand focus:outline-none";

export function Card({ title, sub, children, right }: { title?: ReactNode; sub?: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-white p-4 md:p-5">
      {(title || right) && (
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div>
            {title && <h2 className="font-display text-[17px] font-bold text-ink">{title}</h2>}
            {sub && <p className="mt-0.5 text-[13px] text-muted">{sub}</p>}
          </div>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

/** Collapsible group inside an editor. */
export function Fold({ title, children, open: initial = false, badge }: { title: string; children: ReactNode; open?: boolean; badge?: ReactNode }) {
  const [open, setOpen] = useState(initial);
  return (
    <div className="rounded-xl border border-line">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left">
        <span className="flex items-center gap-2 text-[14px] font-semibold text-ink">
          {title} {badge}
        </span>
        <ChevronDown size={17} className={`shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="grid gap-3 border-t border-line px-4 py-4">{children}</div>}
    </div>
  );
}

export function Counter({ value, limit, min = 0 }: { value: string; limit: number; min?: number }) {
  const n = value.length;
  const tone = n > limit ? "text-red-600" : n && n < min ? "text-amber-600" : "text-muted";
  return (
    <span className={`text-[12px] font-normal tabular-nums ${tone}`}>
      {n}/{limit}
      {n > limit ? " · too long" : n && n < min ? " · short" : ""}
    </span>
  );
}

export function Field({ label, hint, counter, children }: { label: ReactNode; hint?: ReactNode; counter?: ReactNode; children: ReactNode }) {
  return (
    <label className="grid gap-1">
      <span className="flex items-baseline justify-between gap-2 text-[13px] font-semibold text-ink">
        {label} {counter}
      </span>
      {children}
      {hint && <span className="text-[12px] text-muted">{hint}</span>}
    </label>
  );
}

export function Text({ value, onChange, placeholder, mono, type = "text" }: { value: string | undefined; onChange: (v: string) => void; placeholder?: string; mono?: boolean; type?: string }) {
  return <input type={type} className={mono ? monoCls : inputCls} value={value ?? ""} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />;
}

export function Area({ value, onChange, placeholder, rows = 3, mono }: { value: string | undefined; onChange: (v: string) => void; placeholder?: string; rows?: number; mono?: boolean }) {
  return <textarea rows={rows} className={mono ? monoCls : inputCls} value={value ?? ""} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />;
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode }) {
  return (
    <label className="flex items-start gap-2.5 text-[14px] text-ink">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--color-brand)]" />
      <span>
        {label}
        {hint && <span className="block text-[12px] text-muted">{hint}</span>}
      </span>
    </label>
  );
}

export function Badge({ tone, children }: { tone: "red" | "amber" | "green" | "grey" | "blue"; children: ReactNode }) {
  const c = { red: "bg-red-100 text-red-700", amber: "bg-amber-100 text-amber-800", green: "bg-emerald-100 text-emerald-800", grey: "bg-mist text-muted", blue: "bg-sky-100 text-sky-800" }[tone];
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${c}`}>{children}</span>;
}

export const scoreTone = (n: number) => (n >= 80 ? "green" : n >= 50 ? "amber" : "red") as "green" | "amber" | "red";

export function ScoreRing({ score, size = 84 }: { score: number; size?: number }) {
  const r = size / 2 - 7;
  const c = 2 * Math.PI * r;
  const color = score >= 80 ? "#059669" : score >= 50 ? "#d97706" : "#dc2626";
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`SEO score ${score} out of 100`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#eef0f3" strokeWidth="7" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${(score / 100) * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" fontSize={size / 3.6} fontWeight="700" fill="#0f172a">
        {score}
      </text>
    </svg>
  );
}

export function GooglePreview({ title, url, description }: { title: string; url: string; description: string }) {
  return (
    <div className="rounded-xl border border-line bg-white p-3" aria-label="Google search preview">
      <p className="text-[11px] font-semibold tracking-wide text-muted uppercase">Google preview</p>
      <p className="mt-1 truncate text-[12px] text-[#202124]">{url.replace("https://", "")}</p>
      <p className="mt-0.5 line-clamp-1 text-[17px] leading-snug text-[#1a0dab]">{title}</p>
      <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-[#4d5156]">{description}</p>
    </div>
  );
}

export function SocialPreview({ title, description, image, url }: { title: string; description: string; image: string; url: string }) {
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-white" aria-label="Social share preview">
      <p className="px-3 pt-2 text-[11px] font-semibold tracking-wide text-muted uppercase">WhatsApp / Facebook preview</p>
      <img src={image} alt="" className="mt-2 aspect-[1.91/1] w-full bg-mist object-cover" />
      <div className="bg-[#f0f2f5] px-3 py-2">
        <p className="truncate text-[11px] text-muted uppercase">{url.replace(/^https:\/\//, "").split("/")[0]}</p>
        <p className="line-clamp-1 text-[14px] font-semibold text-ink">{title}</p>
        <p className="line-clamp-2 text-[12px] text-muted">{description}</p>
      </div>
    </div>
  );
}

/** Editable list of [question, answer] pairs. */
export function PairsEditor({ value, onChange }: { value: [string, string][] | undefined; onChange: (v: [string, string][]) => void }) {
  const list = value ?? [];
  const set = (i: number, k: 0 | 1, v: string) => onChange(list.map((p, j) => (j === i ? ((k === 0 ? [v, p[1]] : [p[0], v]) as [string, string]) : p)));
  return (
    <div className="grid gap-3">
      {list.map((p, i) => (
        <div key={i} className="grid gap-2 rounded-xl bg-mist p-3">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-muted">Question {i + 1}</span>
            <button type="button" onClick={() => onChange(list.filter((_, j) => j !== i))} className="text-[12px] font-semibold text-red-600">Remove</button>
          </div>
          <input className={inputCls} value={p[0]} placeholder="e.g. Do you deliver to Slough town centre?" onChange={(e) => set(i, 0, e.target.value)} />
          <textarea rows={2} className={inputCls} value={p[1]} placeholder="Answer" onChange={(e) => set(i, 1, e.target.value)} />
        </div>
      ))}
      {list.length < 20 && (
        <button type="button" onClick={() => onChange([...list, ["", ""]])} className="justify-self-start rounded-full border border-line px-4 py-1.5 text-[13px] font-semibold text-ink hover:border-brand hover:text-brand">
          + Add question
        </button>
      )}
    </div>
  );
}
