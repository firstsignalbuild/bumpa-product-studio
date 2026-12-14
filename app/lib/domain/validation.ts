// Validators. Money and barcodes are handled as strings end to end so leading
// zeros and decimal precision survive every round trip.

export interface FieldError {
  field: string;
  message: string;
  /** Owner GID the error belongs to (product or variant). */
  ownerId?: string;
  rowLabel?: string;
}

/** Shopify money input: up to 2 decimals for USD. Returns canonical string or an error. */
export function parseMoney(input: string, currencyDecimals = 2): { ok: true; value: string } | { ok: false; error: string } {
  const s = input.trim().replace(/^\$/, "").replace(/,/g, "");
  if (s === "") return { ok: false, error: "Price is required" };
  const re = new RegExp(`^\\d{1,9}(\\.\\d{1,${currencyDecimals}})?$`);
  if (!re.test(s)) {
    if (/^-/.test(s)) return { ok: false, error: "Price cannot be negative" };
    if (/^\d+\.\d+$/.test(s)) return { ok: false, error: `Price allows at most ${currencyDecimals} decimal places` };
    return { ok: false, error: "Price must be a number such as 4.99" };
  }
  const [whole, frac = ""] = s.split(".");
  return { ok: true, value: `${String(Number(whole))}.${frac.padEnd(currencyDecimals, "0")}` };
}

/** Canonical decimal string without float math: "4.990" -> "4.99", "05" -> "5". */
export function canonicalDecimal(s: string): string | null {
  const m = /^(\d+)(?:\.(\d*))?$/.exec(s.trim());
  if (!m) return null;
  const whole = m[1].replace(/^0+(?=\d)/, "");
  const frac = (m[2] ?? "").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}

/** Compare two money strings exactly (no float rounding). */
export function moneyEquals(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return a === b;
  const ca = canonicalDecimal(a);
  const cb = canonicalDecimal(b);
  return ca !== null && cb !== null ? ca === cb : a === b;
}

/** Barcode stays a string. Leading zeros are preserved. */
export function validateBarcode(input: string): { ok: true; value: string } | { ok: false; error: string } {
  const s = input.trim();
  if (s === "") return { ok: true, value: "" };
  if (s.length > 255) return { ok: false, error: "Barcode is longer than 255 characters" };
  if (!/^[0-9A-Za-z\-. ]+$/.test(s)) return { ok: false, error: "Barcode contains unsupported characters" };
  return { ok: true, value: s };
}

/** Normalized SKU for duplicate comparison: trimmed, case-insensitive, inner whitespace collapsed. */
export function normalizeSku(sku: string | null | undefined): string {
  return (sku ?? "").trim().replace(/\s+/g, " ").toUpperCase();
}

export function validateSku(input: string): { ok: true; value: string } | { ok: false; error: string } {
  const s = input.trim();
  if (s.length > 255) return { ok: false, error: "SKU is longer than 255 characters" };
  if (/[\t\n\r]/.test(s)) return { ok: false, error: "SKU cannot contain tabs or line breaks" };
  return { ok: true, value: s };
}

export function validatePositiveInt(input: string | number | null, label: string): string | null {
  if (input === null || input === "") return null;
  const n = typeof input === "number" ? input : Number(String(input).trim());
  if (!Number.isInteger(n) || n < 1) return `${label} must be a whole number of at least 1`;
  return null;
}

/** FR-06: positive integer case pack; inner pack, when given, must divide case pack. */
export function validateWholesalePacks(caseQty: string | null, innerPack: string | null): FieldError[] {
  const errors: FieldError[] = [];
  const e1 = validatePositiveInt(caseQty, "Units per case");
  if (e1) errors.push({ field: "case_quantity", message: e1 });
  const e2 = validatePositiveInt(innerPack, "Units per inner pack");
  if (e2) errors.push({ field: "inner_pack", message: e2 });
  if (!e1 && !e2 && caseQty && innerPack && Number(caseQty) % Number(innerPack) !== 0) {
    errors.push({ field: "inner_pack", message: `Units per inner pack (${innerPack}) must divide units per case (${caseQty})` });
  }
  return errors;
}

export function validateChoice(value: string | null, choices: string[] | undefined, label: string): string | null {
  if (!value || !choices) return null;
  return choices.includes(value) ? null : `${label} must be one of: ${choices.join(", ")}`;
}

export function validateUrl(input: string): string | null {
  try {
    const u = new URL(input);
    if (u.protocol !== "https:") return "Links must use https";
    return null;
  } catch {
    return "Enter a full link starting with https://";
  }
}

const ALLOWED_TAGS = new Set(["p", "br", "strong", "b", "em", "i", "ul", "ol", "li", "h2", "h3", "h4", "a", "span"]);

/**
 * Conservative rich text sanitizer for descriptionHtml. Strips scripts, styles,
 * event handlers, javascript: URLs and any tag outside the allowlist.
 */
export function sanitizeRichText(html: string): string {
  let s = html.replace(/<(script|style|iframe|object|embed)[\s\S]*?<\/\1>/gi, "");
  s = s.replace(/<\/?([a-z0-9]+)([^>]*)>/gi, (m, tag: string, attrs: string) => {
    const t = tag.toLowerCase();
    if (!ALLOWED_TAGS.has(t)) return "";
    if (m.startsWith("</")) return `</${t}>`;
    if (t === "a") {
      const href = /href\s*=\s*"([^"]*)"/i.exec(attrs)?.[1] ?? "";
      if (!/^https?:\/\//i.test(href) && !href.startsWith("/")) return "<a>";
      return `<a href="${href.replace(/"/g, "&quot;")}">`;
    }
    return `<${t}>`;
  });
  return s;
}

export const SEO_GUIDANCE = {
  title: { min: 30, max: 60 },
  description: { min: 70, max: 160 },
};

export function seoGuidance(kind: "title" | "description", value: string | null): string | null {
  const g = SEO_GUIDANCE[kind];
  const n = (value ?? "").length;
  if (n === 0) return null;
  if (n < g.min) return `Shorter than the suggested ${g.min} characters`;
  if (n > g.max) return `Longer than the suggested ${g.max} characters; search engines may cut it off`;
  return null;
}

/** Spreadsheet-safe CSV cell: neutralizes formula injection and quotes. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
