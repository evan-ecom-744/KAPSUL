// Calculs purs : lignes de documents, totaux, TVA, soldes de factures
import type { DBView, DocLine, Rec } from "./types";
import { round2, uid, todayISO, daysBetween } from "./format";

export const STOCKED_TYPES = ["stocke", "fabrique", "matiere", "consommable"];

export function lineTotal(l: Partial<DocLine>): number {
  const q = Number(l.qty) || 0;
  const p = Number(l.price) || 0;
  const d = Number(l.discount) || 0;
  return round2(q * p * (1 - d / 100));
}

export interface Totals {
  ht: number;
  tva: number;
  ttc: number;
  byRate: { rate: number; base: number; tax: number }[];
}

export function docTotals(lines: Partial<DocLine>[] | undefined): Totals {
  const map = new Map<number, number>();
  let ht = 0;
  for (const l of lines || []) {
    const t = lineTotal(l);
    ht += t;
    const rate = Number(l.vat) || 0;
    map.set(rate, (map.get(rate) || 0) + t);
  }
  const byRate = [...map.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([rate, base]) => ({ rate, base: round2(base), tax: round2((base * rate) / 100) }));
  const tva = round2(byRate.reduce((s, r) => s + r.tax, 0));
  ht = round2(ht);
  return { ht, tva, ttc: round2(ht + tva), byRate };
}

export function withTotals<T extends Record<string, unknown>>(data: T): T {
  const lines = (data.lines as DocLine[]) || [];
  const t = docTotals(lines);
  return { ...data, totalHT: t.ht, totalTVA: t.tva, totalTTC: t.ttc };
}

export function newLine(partial: Partial<DocLine> = {}): DocLine {
  return { id: uid(), label: "", qty: 1, unit: "u", price: 0, discount: 0, vat: 20, ...partial };
}

export function cloneLines(lines: DocLine[] | undefined): DocLine[] {
  return (lines || []).map((l) => ({ ...l, id: uid() }));
}

/** Montant déjà réglé sur une facture client. */
export function invoicePaid(db: DBView, invoiceId: string): number {
  return round2(
    db
      .list("paiements")
      .filter((p) => p.facture === invoiceId && p.direction === "entree")
      .reduce((s, p) => s + (Number(p.amount) || 0), 0),
  );
}

export function invoiceCredited(db: DBView, invoiceId: string): number {
  return round2(
    db
      .list("avoirs")
      .filter((a) => a.facture === invoiceId && a.status !== "brouillon")
      .reduce((s, a) => s + (Number(a.totalTTC) || 0), 0),
  );
}

export function invoiceRemaining(db: DBView, inv: Rec): number {
  if (inv.status === "annulee" || inv.status === "brouillon") return 0;
  return Math.max(0, round2((Number(inv.totalTTC) || 0) - invoicePaid(db, inv.id) - invoiceCredited(db, inv.id)));
}

export function supplierInvoicePaid(db: DBView, id: string): number {
  return round2(
    db
      .list("paiements")
      .filter((p) => p.factureFournisseur === id && p.direction === "sortie")
      .reduce((s, p) => s + (Number(p.amount) || 0), 0),
  );
}

export function supplierInvoiceRemaining(db: DBView, inv: Rec): number {
  return Math.max(0, round2((Number(inv.totalTTC) || 0) - supplierInvoicePaid(db, inv.id)));
}

export function isOverdue(due: string | undefined, today = todayISO()): boolean {
  return !!due && daysBetween(today, due) < 0;
}

/** Jours ouvrés entre deux dates incluses (hors samedi/dimanche). */
export function businessDays(start: string, end: string): number {
  if (!start || !end) return 0;
  const s = new Date(start + "T00:00:00");
  const e = new Date(end + "T00:00:00");
  if (e < s) return 0;
  let n = 0;
  for (const d = new Date(s); d <= e; d.setDate(d.getDate() + 1)) {
    const wd = d.getDay();
    if (wd !== 0 && wd !== 6) n++;
  }
  return n;
}

/** Stock courant par article (somme des mouvements). Mémoïsé par référence de liste. */
const stockCache = new WeakMap<object, Map<string, number>>();
export function stockMap(mouvements: Rec[]): Map<string, number> {
  const hit = stockCache.get(mouvements);
  if (hit) return hit;
  const m = new Map<string, number>();
  for (const mv of mouvements) {
    if (!mv.article) continue;
    m.set(mv.article, round2((m.get(mv.article) || 0) + (Number(mv.qty) || 0)));
  }
  stockCache.set(mouvements, m);
  return m;
}

export function stockOf(db: DBView, articleId: string): number {
  return stockMap(db.list("mouvements")).get(articleId) || 0;
}
