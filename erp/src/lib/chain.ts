// Empreintes chaînées (journal d'audit, scellement fiscal) et matrice des droits.
// Module sans dépendance au store pour éviter les imports circulaires.
import type { Access, AuditEntry, FiscalSeal, LineKey, Role } from "./types";
import { sha256 } from "./sha256";

export type ModuleKey = LineKey | "admin";

export function auditHash(e: Omit<AuditEntry, "hash">): string {
  return sha256([e.prev, e.at, e.user, e.action, e.collection || "", e.recordId || "", e.label, e.changes || ""].join("|"));
}

export function sealHash(s: Omit<FiscalSeal, "hash" | "id">): string {
  return sha256([s.prev, s.coll, s.recId, s.number, s.date, s.ttc.toFixed(2), s.partner, s.at].join("|"));
}

const W: Access = "write";
const R: Access = "read";
const N: Access = "none";

export const MATRIX: Record<Role, Record<ModuleKey, Access>> = {
  admin: { ventes: W, achats: W, stock: W, fabrication: W, finance: W, equipe: W, projets: W, bureau: W, admin: W },
  comptable: { ventes: R, achats: W, stock: R, fabrication: R, finance: W, equipe: R, projets: R, bureau: W, admin: N },
  commercial: { ventes: W, achats: R, stock: R, fabrication: N, finance: N, equipe: N, projets: W, bureau: W, admin: N },
  logistique: { ventes: R, achats: W, stock: W, fabrication: W, finance: N, equipe: N, projets: R, bureau: R, admin: N },
  rh: { ventes: N, achats: N, stock: N, fabrication: N, finance: N, equipe: W, projets: R, bureau: R, admin: N },
  lecture: { ventes: R, achats: R, stock: R, fabrication: R, finance: R, equipe: N, projets: R, bureau: R, admin: N },
};

/** Collections fiscales : verrouillées une fois émises, numérotées sans trou, scellées. */
export const FISCAL: Record<string, { draft: string | null }> = {
  factures: { draft: "brouillon" },
  avoirs: { draft: "brouillon" },
  "tickets-caisse": { draft: null },
  clotures: { draft: null },
};

/** Champs encore modifiables sur un document fiscal émis. */
export const FISCAL_MUTABLE = new Set(["status", "reminders", "lastReminder", "stockDone", "billed", "einvoiceStatus", "internalNotes", "closure"]);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function isFiscalLocked(coll: string, rec: Record<string, any> | undefined): boolean {
  const f = FISCAL[coll];
  if (!f || !rec) return false;
  if (f.draft === null) return true;
  return rec.status !== f.draft && !!rec.number;
}
