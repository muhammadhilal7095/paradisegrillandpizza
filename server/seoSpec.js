// @ts-check
/**
 * Cleans SEO settings against src/config/seo-spec.json before they are saved. The PHP twin is
 * seo_clean() in public/seo-api/lib.php; both follow the same spec so the rules can't drift.
 *
 * Types: str (one line), text (multi-line), raw (scripts, kept as typed), url (/path or https://),
 * path (/path), bool, num (0–1), enum, pairs ([question, answer] list), obj, map (keyed object), list.
 * Empty values are dropped.
 */

/** @typedef {[string, ...any[]]} Rule */

const cut = (/** @type {string} */ s, /** @type {number} */ n) => [...s].slice(0, n).join("");

/**
 * @param {Rule} rule
 * @param {unknown} v
 * @returns {unknown} the cleaned value, or undefined when empty/invalid
 */
export function clean(rule, v) {
  const [type, a, b, c] = rule;
  switch (type) {
    case "str": {
      if (typeof v !== "string") return undefined;
      const s = cut(v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim(), a);
      return s || undefined;
    }
    case "text": {
      if (typeof v !== "string") return undefined;
      const s = cut(v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, "").trim(), a);
      return s || undefined;
    }
    case "raw": {
      if (typeof v !== "string") return undefined;
      const s = cut(v.replace(/\u0000/g, "").trim(), a);
      return s || undefined;
    }
    case "url": {
      const s = clean(["str", a], v);
      return typeof s === "string" && /^(\/(?!\/)|https:\/\/)\S*$/.test(s) ? s : undefined;
    }
    case "path": {
      const s = clean(["str", a], v);
      return typeof s === "string" && /^\/(?!\/)\S*$/.test(s) ? s : undefined;
    }
    case "bool":
      return typeof v === "boolean" ? v : undefined;
    case "num": {
      const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
      return Number.isFinite(n) && n >= 0 && n <= 1 ? Math.round(n * 10) / 10 : undefined;
    }
    case "enum":
      return /** @type {unknown[]} */ (a).find((x) => x === v || (typeof x === "number" && String(x) === v));
    case "pairs": {
      if (!Array.isArray(v)) return undefined;
      const out = v
        .slice(0, a)
        .filter((p) => Array.isArray(p))
        .map((p) => [clean(["str", b], p[0]), clean(["text", c], p[1])])
        .filter((p) => p[0] && p[1]);
      return out.length ? out : undefined;
    }
    case "obj": {
      if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
      /** @type {Record<string, unknown>} */
      const out = {};
      for (const [k, r] of Object.entries(/** @type {Record<string, Rule>} */ (a))) {
        const x = clean(r, /** @type {Record<string, unknown>} */ (v)[k]);
        if (x !== undefined) out[k] = x;
      }
      return Object.keys(out).length ? out : undefined;
    }
    case "map": {
      if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
      const re = new RegExp(a);
      /** @type {Record<string, unknown>} */
      const out = {};
      for (const [k, x] of Object.entries(v).slice(0, b)) {
        if (!re.test(k)) continue;
        const y = clean(c, x);
        if (y !== undefined) out[k] = y;
      }
      return Object.keys(out).length ? out : undefined;
    }
    case "list": {
      if (!Array.isArray(v)) return undefined;
      const out = v.slice(0, a).map((x) => clean(b, x)).filter((x) => x !== undefined);
      return out.length ? out : undefined;
    }
    default:
      return undefined;
  }
}

/** @param {Record<string, Rule>} spec @param {unknown} input */
export function cleanSettings(spec, input) {
  const d = /** @type {Record<string, unknown>} */ (input && typeof input === "object" ? input : {});
  /** @type {Record<string, unknown>} */
  const out = { version: 2 };
  for (const [k, r] of Object.entries(spec)) {
    const x = clean(r, d[k]);
    out[k] = x ?? (r[0] === "list" ? [] : {});
  }
  return out;
}
