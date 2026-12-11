// Flux métier : transformation de documents, stock, paiements, fabrication…
import type { ActionCtx, DocLine, Rec } from "./types";
import {
  cloneLines,
  invoiceRemaining,
  newLine,
  STOCKED_TYPES,
  supplierInvoiceRemaining,
  withTotals,
} from "./calc";
import { addDays, money, round2, todayISO } from "./format";
import { PAYMENT_METHODS } from "./options";

/** Crée un document dérivé (devis → commande → livraison → facture…). */
export function derive(
  ctx: ActionCtx,
  fromColl: string,
  rec: Rec,
  toColl: string,
  extra: Record<string, unknown> = {},
  opts: { navigate?: boolean; message?: string } = {},
): Rec {
  const partner: Record<string, unknown> = {};
  if (rec.client) partner.client = rec.client;
  if (rec.fournisseur) partner.fournisseur = rec.fournisseur;
  const data = withTotals({
    ...partner,
    lines: cloneLines(rec.lines),
    notes: rec.notes || "",
    origin: { collection: fromColl, id: rec.id, number: rec.number },
    ...extra,
  });
  const created = ctx.db.create(toColl, data);
  ctx.toast(opts.message || `Document ${created.number || ""} créé`, "success");
  if (opts.navigate !== false) ctx.navigate(`/${toColl}/${created.id}`);
  return created;
}

/** Passe les mouvements de stock d'un document (sign = +1 entrée, -1 sortie). */
export function postStock(ctx: ActionCtx, coll: string, rec: Rec, sign: 1 | -1, kind: string): number {
  if (rec.stockDone) {
    ctx.toast("Le stock a déjà été mis à jour pour ce document", "info");
    return 0;
  }
  let n = 0;
  for (const l of (rec.lines || []) as DocLine[]) {
    if (!l.articleId) continue;
    const art = ctx.db.get("articles", l.articleId);
    if (!art || !STOCKED_TYPES.includes(art.type)) continue;
    ctx.db.create("mouvements", {
      date: todayISO(),
      article: art.id,
      qty: sign * (Number(l.qty) || 0),
      kind,
      reference: rec.number || "",
      origin: { collection: coll, id: rec.id, number: rec.number },
    });
    n++;
  }
  ctx.db.update(coll, rec.id, { stockDone: true });
  return n;
}

export async function registerPayment(ctx: ActionCtx, coll: "factures" | "factures-fournisseurs", inv: Rec) {
  const isClient = coll === "factures";
  const remaining = isClient ? invoiceRemaining(ctx.db, inv) : supplierInvoiceRemaining(ctx.db, inv);
  if (remaining <= 0) {
    ctx.toast("Cette facture est déjà soldée", "info");
    return;
  }
  const accounts = ctx.db.list("comptes");
  const values = await ctx.prompt({
    title: isClient ? "Enregistrer un encaissement" : "Enregistrer un règlement fournisseur",
    description: `${inv.number} · reste à payer ${money(remaining)}`,
    fields: [
      { key: "amount", label: "Montant reçu", type: "money", required: true, span: 3 },
      { key: "date", label: "Date", type: "date", required: true, span: 3 },
      { key: "method", label: "Mode de paiement", type: "select", options: PAYMENT_METHODS, span: 3 },
      { key: "account", label: "Compte", type: "relation", relation: "comptes", span: 3 },
    ],
    values: {
      amount: remaining,
      date: todayISO(),
      method: inv.paymentMethod || "virement",
      account: accounts.find((a) => a.kind === "banque")?.id || accounts[0]?.id,
    },
    submitLabel: "Enregistrer le paiement",
  });
  if (!values) return;
  ctx.db.create("paiements", {
    direction: isClient ? "entree" : "sortie",
    amount: round2(Number(values.amount) || 0),
    date: values.date,
    method: values.method,
    account: values.account,
    category: isClient ? "vente" : "achat",
    label: `Règlement ${inv.number}`,
    ...(isClient ? { client: inv.client, facture: inv.id } : { fournisseur: inv.fournisseur, factureFournisseur: inv.id }),
  });
  ctx.toast(`Paiement de ${money(values.amount)} enregistré`, "success");
}

export function finishManufacturing(ctx: ActionCtx, of: Rec) {
  if (of.stockDone) {
    ctx.toast("Cet ordre de fabrication est déjà clôturé", "info");
    return;
  }
  const bom = ctx.db.get("nomenclatures", of.nomenclature);
  if (!bom) {
    ctx.toast("Aucune nomenclature associée : impossible de consommer les composants", "danger");
    return;
  }
  const factor = (Number(of.qty) || 0) / (Number(bom.quantity) || 1);
  for (const c of (bom.components || []) as DocLine[]) {
    if (!c.articleId) continue;
    ctx.db.create("mouvements", {
      date: todayISO(),
      article: c.articleId,
      qty: -round2((Number(c.qty) || 0) * factor),
      kind: "consommation",
      reference: of.number,
      origin: { collection: "fabrications", id: of.id, number: of.number },
    });
  }
  ctx.db.create("mouvements", {
    date: todayISO(),
    article: of.product || bom.product,
    qty: Number(of.qty) || 0,
    kind: "production",
    reference: of.number,
    origin: { collection: "fabrications", id: of.id, number: of.number },
  });
  ctx.db.update("fabrications", of.id, { status: "termine", stockDone: true, doneDate: todayISO() });
  ctx.toast(`Fabrication terminée : ${of.qty} produit(s) entré(s) en stock`, "success");
}

export function billProjectTime(ctx: ActionCtx, projet: Rec) {
  if (!projet.client) {
    ctx.toast("Associez d'abord un client à ce projet", "warning");
    return;
  }
  const entries = ctx.db.list("temps").filter((t) => t.projet === projet.id && t.billable && !t.billed);
  if (!entries.length) {
    ctx.toast("Aucun temps facturable en attente sur ce projet", "info");
    return;
  }
  const rate = Number(projet.hourlyRate) || 65;
  const byEmp = new Map<string, number>();
  for (const e of entries) byEmp.set(e.employe || "", (byEmp.get(e.employe || "") || 0) + (Number(e.hours) || 0));
  const lines: DocLine[] = [...byEmp.entries()].map(([empId, h]) => {
    const emp = ctx.db.get("employes", empId);
    return newLine({
      label: `${projet.name} — temps passé${emp ? ` (${emp.firstName} ${emp.lastName})` : ""}`,
      qty: round2(h),
      unit: "h",
      price: rate,
      vat: 20,
    });
  });
  const client = ctx.db.get("clients", projet.client);
  const inv = ctx.db.create(
    "factures",
    withTotals({
      client: projet.client,
      date: todayISO(),
      dueDate: addDays(todayISO(), Number(client?.paymentTerms ?? 30)),
      status: "brouillon",
      nature: "PS",
      lines,
      origin: { collection: "projets", id: projet.id, number: projet.name },
    }),
  );
  for (const e of entries) ctx.db.update("temps", e.id, { billed: true, facture: inv.id });
  ctx.toast(`Facture ${inv.number} créée pour ${entries.length} saisie(s) de temps`, "success");
  ctx.navigate(`/factures/${inv.id}`);
}

export function hireCandidate(ctx: ActionCtx, cand: Rec) {
  const parts = String(cand.name || "").trim().split(/\s+/);
  const firstName = parts.shift() || "";
  const emp = ctx.db.create("employes", {
    firstName,
    lastName: parts.join(" "),
    jobTitle: cand.position || "",
    email: cand.email || "",
    phone: cand.phone || "",
    hireDate: cand.availability || todayISO(),
    contract: "CDI",
    status: "essai",
    salary: cand.expectedSalary ? round2(Number(cand.expectedSalary) / 12) : 0,
    leaveBalance: 0,
    weeklyHours: 35,
  });
  ctx.db.update("candidats", cand.id, { stage: "embauche" });
  ctx.toast(`${cand.name} rejoint l'équipe 🎉`, "success");
  ctx.navigate(`/employes/${emp.id}`);
}

export async function adjustStock(ctx: ActionCtx, art: Rec) {
  const values = await ctx.prompt({
    title: `Ajuster le stock — ${art.name}`,
    description: "Saisissez la quantité réellement comptée : l'écart sera enregistré en mouvement d'inventaire.",
    fields: [
      { key: "counted", label: "Quantité comptée", type: "number", required: true, span: 3 },
      { key: "note", label: "Motif", type: "text", span: 3, placeholder: "Inventaire, casse, perte…" },
    ],
    values: {},
    submitLabel: "Enregistrer l'ajustement",
  });
  if (!values) return;
  const current = ctx.db
    .list("mouvements")
    .filter((m) => m.article === art.id)
    .reduce((s, m) => s + (Number(m.qty) || 0), 0);
  const diff = round2((Number(values.counted) || 0) - current);
  if (diff === 0) {
    ctx.toast("Aucun écart : le stock est juste", "info");
    return;
  }
  ctx.db.create("mouvements", {
    date: todayISO(),
    article: art.id,
    qty: diff,
    kind: "inventaire",
    reference: "Inventaire",
    note: values.note || "",
  });
  ctx.toast(`Stock ajusté (${diff > 0 ? "+" : ""}${diff})`, "success");
}
