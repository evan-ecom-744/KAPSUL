// Clôtures de caisse (tickets Z) : totaux du jour, ventilation par mode de paiement et par taux de TVA,
// grand total perpétuel et empreinte chaînée SHA-256 avec la clôture précédente.
import type { DocLine, Rec } from "./types";
import { sha256 } from "./sha256";
import { lineTotal } from "./calc";
import { money, round2, todayISO } from "./format";
import { db } from "./store";

const METHOD_LABELS: Record<string, string> = { carte: "Carte", especes: "Espèces", cheque: "Chèque", virement: "Virement" };

export interface ClosureData {
  date: string;
  count: number;
  totalHT: number;
  totalTVA: number;
  totalTTC: number;
  grandTotal: number;
  byMethod: string;
  byVat: string;
  hash: string;
  ticketIds: string[];
}

/** Calcule la clôture d'une journée à partir des tickets non encore clôturés. */
export function buildClosure(tickets: Rec[], prev: Rec | undefined, date: string): ClosureData | null {
  const day = tickets.filter((t) => t.date === date && !t.closure);
  if (!day.length) return null;
  let ht = 0,
    ttc = 0;
  const methods = new Map<string, number>();
  const vats = new Map<number, { base: number; tva: number }>();
  for (const t of day) {
    ht += Number(t.totalHT) || 0;
    ttc += Number(t.totalTTC) || 0;
    methods.set(t.paymentMethod || "autre", (methods.get(t.paymentMethod || "autre") || 0) + (Number(t.totalTTC) || 0));
    for (const l of (t.lines as DocLine[]) || []) {
      const base = lineTotal(l);
      const rate = Number(l.vat) || 0;
      const v = vats.get(rate) || { base: 0, tva: 0 };
      v.base += base;
      v.tva += (base * rate) / 100;
      vats.set(rate, v);
    }
  }
  const totalHT = round2(ht),
    totalTTC = round2(ttc),
    totalTVA = round2(ttc - ht);
  const grandTotal = round2((Number(prev?.grandTotal) || 0) + totalTTC);
  const byMethod = [...methods.entries()].map(([m, v]) => `${METHOD_LABELS[m] || m} ${money(v)}`).join(" · ");
  const byVat = [...vats.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([r, v]) => `${r} % : base ${money(round2(v.base))}, TVA ${money(round2(v.tva))}`)
    .join(" · ");
  const ids = day.map((t) => t.id).sort();
  const hash = sha256(`${prev?.hash || "GENESIS"}|${date}|${day.length}|${totalHT}|${totalTTC}|${grandTotal}|${ids.join(",")}`);
  return { date, count: day.length, totalHT, totalTVA, totalTTC, grandTotal, byMethod, byVat, hash, ticketIds: ids };
}

export function lastClosure(closures: Rec[]): Rec | undefined {
  return [...closures].sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.number).localeCompare(String(a.number)))[0];
}

/** Journées avec des tickets non clôturés (hors aujourd'hui si exclureAujourdhui). */
export function unclosedDays(tickets: Rec[], excludeToday = false): string[] {
  const t = todayISO();
  return [...new Set(tickets.filter((x) => !x.closure && (!excludeToday || x.date !== t)).map((x) => String(x.date)))].sort();
}

/** Clôture une journée dans la base. Renvoie la clôture créée. */
export function closeDay(date: string): Rec | null {
  const tickets = db.list("tickets-caisse");
  const prev = lastClosure(db.list("clotures"));
  const c = buildClosure(tickets, prev, date);
  if (!c) return null;
  const { ticketIds, ...data } = c;
  const z = db.create("clotures", data as unknown as Record<string, unknown>);
  for (const id of ticketIds) db.update("tickets-caisse", id, { closure: z.id });
  return z;
}
