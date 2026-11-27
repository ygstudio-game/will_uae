const MONTH_MAP: Record<string, string> = {
  jan: "01", january: "01",
  feb: "02", february: "02",
  mar: "03", march: "03",
  apr: "04", april: "04",
  may: "05",
  jun: "06", june: "06",
  jul: "07", july: "07",
  aug: "08", august: "08",
  sep: "09", sept: "09", september: "09",
  oct: "10", october: "10",
  nov: "11", november: "11",
  dec: "12", december: "12",
};

const ARABIC_MONTHS = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];

/**
 * Normalizes any passport/EID date string (YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, DD MMM YYYY, ISO)
 * into canonical ISO "YYYY-MM-DD". Returns "" if unparseable.
 */
export function normalizeDobToIso(raw?: string | null): string {
  if (!raw) return "";
  const s = String(raw).trim();
  if (!s) return "";

  // ISO prefix YYYY-MM-DD...
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY (standard passport/UAE order)
  const dmyMatch = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (dmyMatch) {
    const [, p1, p2, y] = dmyMatch;
    const n1 = parseInt(p1, 10);
    const n2 = parseInt(p2, 10);
    // Standard is DD/MM/YYYY; if p2 > 12, swap
    const day = n2 > 12 ? p2 : p1;
    const month = n2 > 12 ? p1 : p2;
    return `${y}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }

  // DD MMM YYYY or DD Month YYYY (e.g. "26 SEP 1985", "30th January 1983")
  const textMatch = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s,/-]+([A-Za-z]+)[\s,/-]+(\d{4})$/i);
  if (textMatch) {
    const [, d, monStr, y] = textMatch;
    const m = MONTH_MAP[monStr.toLowerCase()];
    if (m) {
      return `${y}-${m}-${d.padStart(2, "0")}`;
    }
  }

  // Fallback JS Date
  const parsed = new Date(s);
  if (!isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, "0");
    const d = String(parsed.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  return "";
}

/**
 * Converts ISO "YYYY-MM-DD" (or any parseable date) to "DD/MM/YYYY" for UI display.
 */
export function isoToDisplayDob(raw?: string | null): string {
  const iso = normalizeDobToIso(raw);
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

/**
 * Formats an Arabic date in [ yyyy/month/dd ] with Arabic month name
 * e.g. "1983/يناير/30"
 */
export function formatDateArabic(raw?: string | null): string {
  const iso = normalizeDobToIso(raw);
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  const monthIndex = parseInt(m, 10) - 1;
  const arMonth = ARABIC_MONTHS[monthIndex] || m;
  return `${y}/${arMonth}/${parseInt(d, 10)}`;
}

/**
 * Formats user typing into DD/MM/YYYY progressively.
 */
export function maskDobInput(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

