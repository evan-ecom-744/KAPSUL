// Périodes de filtrage (« ce mois », « cette semaine »…).
import { addDays, addMonths, parseISO, toISO, todayISO } from "./format";

export const PERIOD_OPTIONS = [
  { value: "jour", label: "Aujourd'hui" },
  { value: "semaine", label: "Cette semaine" },
  { value: "mois", label: "Ce mois-ci" },
  { value: "mois-dernier", label: "Le mois dernier" },
  { value: "trimestre", label: "Ce trimestre" },
  { value: "annee", label: "Cette année" },
];

export function periodRange(p: string | null | undefined, today = todayISO()): [string, string] | null {
  if (!p) return null;
  const d = parseISO(today)!;
  const y = d.getFullYear();
  const m = d.getMonth();
  switch (p) {
    case "jour":
      return [today, today];
    case "semaine": {
      const dow = (d.getDay() + 6) % 7;
      const start = addDays(today, -dow);
      return [start, addDays(start, 6)];
    }
    case "mois":
      return [toISO(new Date(y, m, 1)), toISO(new Date(y, m + 1, 0))];
    case "mois-dernier": {
      const s = addMonths(toISO(new Date(y, m, 1)), -1);
      return [s, toISO(new Date(y, m, 0))];
    }
    case "trimestre": {
      const q = Math.floor(m / 3) * 3;
      return [toISO(new Date(y, q, 1)), toISO(new Date(y, q + 3, 0))];
    }
    case "annee":
      return [`${y}-01-01`, `${y}-12-31`];
    default:
      return null;
  }
}

export function inPeriod(date: string | undefined, range: [string, string] | null): boolean {
  if (!range) return true;
  if (!date) return false;
  const d = date.slice(0, 10);
  return d >= range[0] && d <= range[1];
}
