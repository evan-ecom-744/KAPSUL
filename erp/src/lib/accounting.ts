// Comptabilité générée automatiquement depuis les documents (Plan Comptable Général).
// Partie double : chaque pièce est équilibrée. Export FEC conforme à l'art. A47 A-1 du LPF.
import type { DBView, DocLine, Rec } from "./types";
import { docTotals, lineTotal } from "./calc";
import { round2, ym } from "./format";

export const PCG: Record<string, string> = {
  "101000": "Capital",
  "108000": "Compte de l'exploitant",
  "164000": "Emprunts auprès des établissements de crédit",
  "401000": "Fournisseurs",
  "411000": "Clients",
  "421000": "Personnel — rémunérations dues",
  "445510": "TVA à décaisser",
  "445660": "TVA déductible sur ABS",
  "445710": "TVA collectée",
  "512000": "Banque",
  "530000": "Caisse",
  "601000": "Achats de matières premières",
  "604000": "Achats d'études et prestations",
  "606100": "Fournitures non stockables (eau, énergie)",
  "606400": "Fournitures administratives",
  "607000": "Achats de marchandises",
  "613200": "Locations immobilières",
  "615000": "Entretien et réparations",
  "616000": "Primes d'assurance",
  "622000": "Rémunérations d'intermédiaires et honoraires",
  "623000": "Publicité, publications",
  "624000": "Transports de biens",
  "625000": "Déplacements, missions et réceptions",
  "626000": "Frais postaux et télécommunications",
  "627000": "Services bancaires",
  "628000": "Divers",
  "635000": "Autres impôts, taxes",
  "641000": "Rémunérations du personnel",
  "645000": "Charges de sécurité sociale",
  "701000": "Ventes de produits finis",
  "706000": "Prestations de services",
  "707000": "Ventes de marchandises",
  "758000": "Produits divers de gestion courante",
};

export const JOURNALS: Record<string, string> = {
  VE: "Ventes",
  AC: "Achats",
  BQ: "Banque",
  CA: "Caisse",
  OD: "Opérations diverses",
};

export interface EntryLine {
  account: string;
  aux?: string;
  auxLabel?: string;
  label: string;
  debit: number;
  credit: number;
}

export interface Entry {
  journal: keyof typeof JOURNALS;
  num: string;
  date: string;
  piece: string;
  label: string;
  source?: { collection: string; id: string };
  lines: EntryLine[];
}

const EXPENSE_ACCOUNT: Record<string, string> = {
  "601": "601000",
  "607": "607000",
  "604": "604000",
  "6061": "606100",
  "6064": "606400",
  "613": "613200",
  "615": "615000",
  "616": "616000",
  "622": "622000",
  "623": "623000",
  "624": "624000",
  "626": "626000",
  "628": "628000",
};

const CASH_ACCOUNT: Record<string, string> = {
  salaire: "641000",
  charges_sociales: "645000",
  loyer: "613200",
  energie: "606100",
  impots: "635000",
  tva: "445510",
  banque: "627000",
  note_frais: "421000",
  apport: "108000",
  emprunt: "164000",
  achat: "607000",
  vente: "411000",
  autre: "628000",
};

function revenueAccount(db: DBView, l: DocLine): string {
  const a = l.articleId ? db.get("articles", l.articleId) : undefined;
  if (!a) return "706000";
  if (a.type === "service") return "706000";
  if (a.type === "fabrique") return "701000";
  return "707000";
}

/** Équilibre une pièce en reportant l'écart d'arrondi sur la plus grosse ligne. */
function balance(lines: EntryLine[]): EntryLine[] {
  const d = round2(lines.reduce((s, l) => s + l.debit, 0));
  const c = round2(lines.reduce((s, l) => s + l.credit, 0));
  const diff = round2(d - c);
  if (diff !== 0 && Math.abs(diff) < 1) {
    const target = [...lines].sort((a, b) => b.credit + b.debit - (a.credit + a.debit)).find((l) => (diff > 0 ? l.credit > 0 : l.debit > 0));
    if (target) {
      if (diff > 0) target.credit = round2(target.credit + diff);
      else target.debit = round2(target.debit - diff);
    }
  }
  return lines.filter((l) => l.debit !== 0 || l.credit !== 0);
}

function partnerLabel(db: DBView, coll: string, id?: string) {
  return (id && db.get(coll, id)?.name) || "";
}

function salesLines(db: DBView, r: Rec, sign: 1 | -1, auxCode: string, auxLabel: string): EntryLine[] {
  const t = docTotals(r.lines);
  const byAcc = new Map<string, number>();
  for (const l of (r.lines || []) as DocLine[]) {
    const acc = revenueAccount(db, l);
    byAcc.set(acc, round2((byAcc.get(acc) || 0) + lineTotal(l)));
  }
  const out: EntryLine[] = [];
  const amt = (v: number, debitSide: boolean): Pick<EntryLine, "debit" | "credit"> =>
    (sign === 1) === debitSide ? { debit: round2(v), credit: 0 } : { debit: 0, credit: round2(v) };
  out.push({ account: "411000", aux: auxCode, auxLabel, label: `${r.number} ${auxLabel}`, ...amt(t.ttc, true) });
  for (const [acc, v] of byAcc) out.push({ account: acc, label: `${r.number} ${auxLabel}`, ...amt(v, false) });
  if (t.tva) out.push({ account: "445710", label: `TVA ${r.number}`, ...amt(t.tva, false) });
  return balance(out);
}

export function buildEntries(db: DBView): Entry[] {
  const entries: Entry[] = [];

  for (const f of db.list("factures")) {
    if (f.status === "brouillon" || f.status === "annulee") continue;
    const cl = partnerLabel(db, "clients", f.client);
    entries.push({ journal: "VE", num: "", date: f.date, piece: f.number, label: `Facture ${cl}`, source: { collection: "factures", id: f.id }, lines: salesLines(db, f, 1, `C${f.client}`, cl) });
  }
  for (const a of db.list("avoirs")) {
    if (a.status === "brouillon") continue;
    const cl = partnerLabel(db, "clients", a.client);
    entries.push({ journal: "VE", num: "", date: a.date, piece: a.number, label: `Avoir ${cl}`, source: { collection: "avoirs", id: a.id }, lines: salesLines(db, a, -1, `C${a.client}`, cl) });
  }
  for (const t of db.list("tickets-caisse")) {
    entries.push({ journal: "VE", num: "", date: t.date, piece: t.number, label: "Vente comptoir", source: { collection: "tickets-caisse", id: t.id }, lines: salesLines(db, t, 1, "CCOMPTOIR", "Clients comptoir") });
  }
  for (const f of db.list("factures-fournisseurs")) {
    const sup = partnerLabel(db, "fournisseurs", f.fournisseur);
    const t = docTotals(f.lines);
    const acc = EXPENSE_ACCOUNT[f.category] || "607000";
    entries.push({
      journal: "AC",
      num: "",
      date: f.date,
      piece: f.supplierRef || f.number,
      label: `Facture ${sup}`,
      source: { collection: "factures-fournisseurs", id: f.id },
      lines: balance([
        { account: acc, label: `${sup} ${f.supplierRef || f.number}`, debit: t.ht, credit: 0 },
        { account: "445660", label: `TVA ${sup}`, debit: t.tva, credit: 0 },
        { account: "401000", aux: `F${f.fournisseur}`, auxLabel: sup, label: `${sup} ${f.supplierRef || f.number}`, debit: 0, credit: t.ttc },
      ]),
    });
  }
  for (const n of db.list("notes-de-frais")) {
    if (!["approuvee", "remboursee"].includes(n.status)) continue;
    const emp = db.get("employes", n.employe);
    const empLabel = emp ? `${emp.firstName} ${emp.lastName}` : "Salarié";
    const ttc = Number(n.amountTTC) || 0;
    const tva = Number(n.vat) || 0;
    const acc = n.category === "fournitures" ? "606400" : n.category === "carburant" ? "606100" : "625000";
    entries.push({
      journal: "OD",
      num: "",
      date: n.date,
      piece: n.number,
      label: `Note de frais ${empLabel}`,
      source: { collection: "notes-de-frais", id: n.id },
      lines: balance([
        { account: acc, label: n.label, debit: round2(ttc - tva), credit: 0 },
        { account: "445660", label: `TVA ${n.number}`, debit: tva, credit: 0 },
        { account: "421000", aux: `S${n.employe}`, auxLabel: empLabel, label: n.label, debit: 0, credit: ttc },
      ]),
    });
  }
  for (const p of db.list("paiements")) {
    const acc = db.get("comptes", p.account);
    const treasury = acc?.kind === "caisse" ? "530000" : "512000";
    const journal = acc?.kind === "caisse" ? "CA" : "BQ";
    const amount = round2(Number(p.amount) || 0);
    let counter = CASH_ACCOUNT[p.category] || (p.direction === "entree" ? "758000" : "628000");
    let aux: string | undefined;
    let auxLabel: string | undefined;
    if (p.direction === "entree") {
      if (p.facture) {
        const f = db.get("factures", p.facture);
        counter = "411000";
        aux = `C${f?.client || p.client}`;
        auxLabel = partnerLabel(db, "clients", f?.client || p.client);
      } else if (p.category === "vente") {
        counter = "411000";
        aux = p.client ? `C${p.client}` : "CCOMPTOIR";
        auxLabel = p.client ? partnerLabel(db, "clients", p.client) : "Clients comptoir";
      } else if (p.category === "autre") counter = "758000";
    } else {
      if (p.factureFournisseur) {
        const f = db.get("factures-fournisseurs", p.factureFournisseur);
        counter = "401000";
        aux = `F${f?.fournisseur || p.fournisseur}`;
        auxLabel = partnerLabel(db, "fournisseurs", f?.fournisseur || p.fournisseur);
      } else if (p.category === "note_frais") {
        const n = db.get("notes-de-frais", p.noteFrais);
        aux = n ? `S${n.employe}` : undefined;
      }
    }
    const lines: EntryLine[] =
      p.direction === "entree"
        ? [
            { account: treasury, label: p.label || "Encaissement", debit: amount, credit: 0 },
            { account: counter, aux, auxLabel, label: p.label || "Encaissement", debit: 0, credit: amount },
          ]
        : [
            { account: counter, aux, auxLabel, label: p.label || "Décaissement", debit: amount, credit: 0 },
            { account: treasury, label: p.label || "Décaissement", debit: 0, credit: amount },
          ];
    entries.push({ journal, num: "", date: p.date, piece: p.reference || p.label || "", label: p.label || "", source: { collection: "paiements", id: p.id }, lines });
  }

  entries.sort((a, b) => a.date.localeCompare(b.date) || a.journal.localeCompare(b.journal));
  const counters: Record<string, number> = {};
  for (const e of entries) {
    counters[e.journal] = (counters[e.journal] || 0) + 1;
    e.num = `${e.journal}${String(counters[e.journal]).padStart(5, "0")}`;
  }
  return entries;
}

export interface BalanceRow {
  account: string;
  label: string;
  debit: number;
  credit: number;
  solde: number;
}

export function trialBalance(entries: Entry[], from?: string, to?: string): BalanceRow[] {
  const map = new Map<string, BalanceRow>();
  for (const e of entries) {
    if ((from && e.date < from) || (to && e.date > to)) continue;
    for (const l of e.lines) {
      const row = map.get(l.account) || { account: l.account, label: PCG[l.account] || l.account, debit: 0, credit: 0, solde: 0 };
      row.debit = round2(row.debit + l.debit);
      row.credit = round2(row.credit + l.credit);
      row.solde = round2(row.debit - row.credit);
      map.set(l.account, row);
    }
  }
  return [...map.values()].sort((a, b) => a.account.localeCompare(b.account));
}

export interface VatMonth {
  month: string;
  collected: number;
  deductible: number;
  net: number;
  bases: { rate: number; base: number; tax: number }[];
}

export function vatByMonth(db: DBView): VatMonth[] {
  const months = new Map<string, VatMonth>();
  const get = (m: string) => {
    let v = months.get(m);
    if (!v) {
      v = { month: m, collected: 0, deductible: 0, net: 0, bases: [] };
      months.set(m, v);
    }
    return v;
  };
  const addBase = (v: VatMonth, rate: number, base: number, tax: number) => {
    const b = v.bases.find((x) => x.rate === rate);
    if (b) {
      b.base = round2(b.base + base);
      b.tax = round2(b.tax + tax);
    } else v.bases.push({ rate, base: round2(base), tax: round2(tax) });
  };
  const sales = (r: Rec, sign: number) => {
    const t = docTotals(r.lines);
    const v = get(ym(r.date));
    v.collected = round2(v.collected + sign * t.tva);
    for (const x of t.byRate) addBase(v, x.rate, sign * x.base, sign * x.tax);
  };
  for (const f of db.list("factures")) if (f.status !== "brouillon" && f.status !== "annulee") sales(f, 1);
  for (const a of db.list("avoirs")) if (a.status !== "brouillon") sales(a, -1);
  for (const t of db.list("tickets-caisse")) sales(t, 1);
  for (const f of db.list("factures-fournisseurs")) {
    const v = get(ym(f.date));
    v.deductible = round2(v.deductible + docTotals(f.lines).tva);
  }
  for (const n of db.list("notes-de-frais")) {
    if (!["approuvee", "remboursee"].includes(n.status)) continue;
    const v = get(ym(n.date));
    v.deductible = round2(v.deductible + (Number(n.vat) || 0));
  }
  for (const v of months.values()) {
    v.net = round2(v.collected - v.deductible);
    v.bases.sort((a, b) => b.rate - a.rate);
  }
  return [...months.values()].sort((a, b) => b.month.localeCompare(a.month));
}

const fecAmount = (n: number) => n.toFixed(2).replace(".", ",");
const fecDate = (iso: string) => iso.replace(/-/g, "");
const clean = (s: unknown) => String(s ?? "").replace(/[|\r\n\t]/g, " ").trim();

/** Fichier des Écritures Comptables (séparateur « | »). */
export function buildFEC(entries: Entry[], year?: string): string {
  const header = [
    "JournalCode",
    "JournalLib",
    "EcritureNum",
    "EcritureDate",
    "CompteNum",
    "CompteLib",
    "CompAuxNum",
    "CompAuxLib",
    "PieceRef",
    "PieceDate",
    "EcritureLib",
    "Debit",
    "Credit",
    "EcritureLet",
    "DateLet",
    "ValidDate",
    "Montantdevise",
    "Idevise",
  ].join("|");
  const rows: string[] = [header];
  for (const e of entries) {
    if (year && !e.date.startsWith(year)) continue;
    for (const l of e.lines) {
      rows.push(
        [
          e.journal,
          JOURNALS[e.journal],
          e.num,
          fecDate(e.date),
          l.account,
          clean(PCG[l.account] || l.account),
          clean(l.aux || ""),
          clean(l.auxLabel || ""),
          clean(e.piece || e.num),
          fecDate(e.date),
          clean(l.label || e.label),
          fecAmount(l.debit),
          fecAmount(l.credit),
          "",
          "",
          fecDate(e.date),
          "",
          "",
        ].join("|"),
      );
    }
  }
  return rows.join("\r\n");
}
