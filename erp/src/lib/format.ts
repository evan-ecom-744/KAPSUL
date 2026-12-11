// Outils de formatage (fr-FR) et utilitaires de dates

const eurFmt = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const eurFmt0 = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const numFmt = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
const compactFmt = new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 });

export const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export function money(n: unknown, opts: { round?: boolean } = {}): string {
  const v = Number(n) || 0;
  return opts.round ? eurFmt0.format(v) : eurFmt.format(v);
}

export function moneyCompact(n: unknown): string {
  const v = Number(n) || 0;
  if (Math.abs(v) < 10000) return eurFmt0.format(v);
  return compactFmt.format(v) + " €";
}

export function num(n: unknown): string {
  return numFmt.format(Number(n) || 0);
}

export function pct(n: unknown): string {
  return `${numFmt.format(Number(n) || 0)} %`;
}

export function pad(n: number, size = 2) {
  return String(n).padStart(size, "0");
}

/** Date du jour au format AAAA-MM-JJ (heure locale). */
export function todayISO(): string {
  return toISO(new Date());
}

export function toISO(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseISO(iso: string | undefined | null): Date | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function addDays(iso: string, n: number): string {
  const d = parseISO(iso) ?? new Date();
  d.setDate(d.getDate() + n);
  return toISO(d);
}

export function addMonths(iso: string, n: number): string {
  const d = parseISO(iso) ?? new Date();
  d.setMonth(d.getMonth() + n);
  return toISO(d);
}

export function daysBetween(a: string, b: string): number {
  const da = parseISO(a);
  const db = parseISO(b);
  if (!da || !db) return 0;
  return Math.round((db.getTime() - da.getTime()) / 86400000);
}

const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
export const MONTHS_LONG = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
];
export const DAYS_LONG = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

export function fdate(iso: unknown): string {
  const d = parseISO(String(iso || ""));
  if (!d) return "—";
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function fdateShort(iso: unknown): string {
  const d = parseISO(String(iso || ""));
  if (!d) return "—";
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

export function fdateLong(iso: string): string {
  const d = parseISO(iso);
  if (!d) return "—";
  return `${DAYS_LONG[d.getDay()]} ${d.getDate()} ${MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`;
}

export function monthLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return `${MONTHS[(m || 1) - 1]} ${String(y).slice(2)}`;
}

/** « aujourd'hui », « dans 3 j », « il y a 2 j » */
export function relDays(iso: string | undefined): string {
  if (!iso) return "";
  const n = daysBetween(todayISO(), iso);
  if (n === 0) return "aujourd'hui";
  if (n === 1) return "demain";
  if (n === -1) return "hier";
  return n > 0 ? `dans ${n} j` : `il y a ${-n} j`;
}

export function timeAgo(isoDateTime: string): string {
  const t = new Date(isoDateTime).getTime();
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
  return `il y a ${Math.round(s / 86400)} j`;
}

export function uid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Minuscules sans accents, pour la recherche. */
export function norm(s: unknown): string {
  return String(s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’']/g, " ")
    .trim();
}

export function parseNumber(v: unknown): number {
  if (typeof v === "number") return v;
  if (v == null) return 0;
  const s = String(v)
    .replace(/\s| | /g, "")
    .replace(/€|%/g, "")
    .replace(/,(?=\d{1,2}$)/, ".")
    .replace(/,/g, ".");
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}

/** Convertit « 02/12/2026 », « 2026-12-02 », « 2 décembre 2026 » en AAAA-MM-JJ. */
export function parseDateLoose(v: unknown): string {
  if (!v) return "";
  if (v instanceof Date) return toISO(v);
  const s = String(v).trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${pad(Number(m[2]))}-${pad(Number(m[3]))}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(s);
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return `${y}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`;
  }
  const n = norm(s);
  m = /^(\d{1,2})\s+([a-z]+)\.?\s+(\d{4})/.exec(n);
  if (m) {
    const idx = MONTHS_LONG.findIndex((mm) => norm(mm).startsWith(m![2].slice(0, 3)));
    if (idx >= 0) return `${m[3]}-${pad(idx + 1)}-${pad(Number(m[1]))}`;
  }
  return "";
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

export function plural(n: number, one: string, many: string) {
  return `${n} ${n > 1 ? many : one}`;
}

export function ym(iso: string): string {
  return (iso || "").slice(0, 7);
}

export function lastMonths(n: number, from = todayISO()): string[] {
  const out: string[] = [];
  const d = parseISO(from) ?? new Date();
  d.setDate(1);
  for (let i = n - 1; i >= 0; i--) {
    const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
    out.push(`${x.getFullYear()}-${pad(x.getMonth() + 1)}`);
  }
  return out;
}

/** « déc. » à partir de « 2026-12 ». */
export function monthShort(ym: string): string {
  const m = Number(ym.split("-")[1]) || 1;
  return MONTHS[m - 1];
}
