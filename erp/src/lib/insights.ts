// Indicateurs, alertes, « tableau des départs » et résumé du jour.
import type { DBView, LineKey, Rec, Settings, Tone } from "./types";
import { invoiceRemaining, isOverdue, stockMap, supplierInvoiceRemaining, docTotals } from "./calc";
import { addDays, daysBetween, fdate, lastMonths, money, round2, todayISO, ym, plural } from "./format";

export interface Kpis {
  revenueMonth: number;
  revenuePrevMonth: number;
  revenueTrend: number;
  receivable: number;
  overdue: number;
  overdueCount: number;
  payable: number;
  cash: number;
  lowStock: Rec[];
  openOrders: number;
  pipeline: number;
  pipelineWeighted: number;
  stockValue: number;
}

export function accountBalance(db: DBView, accId: string): number {
  const acc = db.get("comptes", accId);
  return round2(
    (Number(acc?.opening) || 0) +
      db
        .list("paiements")
        .filter((p) => p.account === accId)
        .reduce((s, p) => s + (p.direction === "sortie" ? -1 : 1) * (Number(p.amount) || 0), 0),
  );
}

export function revenueForMonth(db: DBView, month: string): number {
  const inv = db
    .list("factures")
    .filter((f) => f.status !== "brouillon" && f.status !== "annulee" && ym(f.date) === month)
    .reduce((s, f) => s + (Number(f.totalHT) || 0), 0);
  const credit = db
    .list("avoirs")
    .filter((a) => a.status !== "brouillon" && ym(a.date) === month)
    .reduce((s, a) => s + (Number(a.totalHT) || 0), 0);
  const pos = db
    .list("tickets-caisse")
    .filter((t) => ym(t.date) === month)
    .reduce((s, t) => s + (Number(t.totalHT) || 0), 0);
  return round2(inv - credit + pos);
}

export function expensesForMonth(db: DBView, month: string): number {
  const ff = db
    .list("factures-fournisseurs")
    .filter((f) => ym(f.date) === month)
    .reduce((s, f) => s + (Number(f.totalHT) || 0), 0);
  const other = db
    .list("paiements")
    .filter((p) => p.direction === "sortie" && !p.factureFournisseur && ym(p.date) === month && !["tva", "note_frais"].includes(p.category))
    .reduce((s, p) => s + (Number(p.amount) || 0), 0);
  return round2(ff + other);
}

export function lowStockArticles(db: DBView): Rec[] {
  const sm = stockMap(db.list("mouvements"));
  return db
    .list("articles")
    .filter((a) => a.type !== "service" && a.active !== false && Number(a.minStock) > 0 && (sm.get(a.id) || 0) <= Number(a.minStock))
    .sort((a, b) => (sm.get(a.id) || 0) / (Number(a.minStock) || 1) - (sm.get(b.id) || 0) / (Number(b.minStock) || 1));
}

export function computeKpis(db: DBView): Kpis {
  const T = todayISO();
  const m = ym(T);
  const prev = lastMonths(2)[0];
  const revenueMonth = revenueForMonth(db, m);
  const revenuePrevMonth = revenueForMonth(db, prev);
  // Tendance à date équivalente : on compare au même jour du mois précédent
  const dayOfMonth = Number(T.slice(8, 10));
  const prevSameDay = round2(
    db
      .list("factures")
      .filter((f) => f.status !== "brouillon" && f.status !== "annulee" && ym(f.date) === prev && Number(f.date.slice(8, 10)) <= dayOfMonth)
      .reduce((s, f) => s + (Number(f.totalHT) || 0), 0) +
      db
        .list("tickets-caisse")
        .filter((t) => ym(t.date) === prev && Number(t.date.slice(8, 10)) <= dayOfMonth)
        .reduce((s, t) => s + (Number(t.totalHT) || 0), 0),
  );
  let receivable = 0;
  let overdue = 0;
  let overdueCount = 0;
  for (const f of db.list("factures")) {
    const rest = invoiceRemaining(db, f);
    receivable += rest;
    if (rest > 0 && isOverdue(f.dueDate)) {
      overdue += rest;
      overdueCount++;
    }
  }
  const payable = db.list("factures-fournisseurs").reduce((s, f) => s + supplierInvoiceRemaining(db, f), 0);
  const cash = db.list("comptes").reduce((s, a) => s + accountBalance(db, a.id), 0);
  const opps = db.list("opportunites").filter((o) => !["gagne", "perdu"].includes(o.stage));
  const sm = stockMap(db.list("mouvements"));
  const stockValue = db.list("articles").reduce((s, a) => s + Math.max(0, sm.get(a.id) || 0) * (Number(a.purchasePrice) || 0), 0);
  return {
    revenueMonth,
    revenuePrevMonth,
    revenueTrend: prevSameDay > 0 ? round2(((revenueMonth - prevSameDay) / prevSameDay) * 100) : 0,
    receivable: round2(receivable),
    overdue: round2(overdue),
    overdueCount,
    payable: round2(payable),
    cash: round2(cash),
    lowStock: lowStockArticles(db),
    openOrders: db.list("commandes").filter((c) => ["confirmee", "en_preparation"].includes(c.status)).length,
    pipeline: round2(opps.reduce((s, o) => s + (Number(o.amount) || 0), 0)),
    pipelineWeighted: round2(opps.reduce((s, o) => s + ((Number(o.amount) || 0) * (Number(o.probability) || 0)) / 100, 0)),
    stockValue: round2(stockValue),
  };
}

// ——— Tableau des départs ———
export interface Departure {
  id: string;
  date: string;
  time?: string;
  line: LineKey;
  title: string;
  who: string;
  href: string;
  state: "late" | "soon" | "ok";
  delay: number;
}

export function departures(db: DBView, horizonDays = 14): Departure[] {
  const T = todayISO();
  const limit = addDays(T, horizonDays);
  const out: Departure[] = [];
  const nameOf = (coll: string, id?: string) => {
    const r = id ? db.get(coll, id) : undefined;
    if (!r) return "";
    return coll === "employes" ? `${r.firstName} ${r.lastName}` : r.name || r.title || "";
  };
  const push = (d: Omit<Departure, "state" | "delay">) => {
    if (!d.date || d.date > limit) return;
    const delay = daysBetween(T, d.date);
    out.push({ ...d, delay, state: delay < 0 ? "late" : delay <= 2 ? "soon" : "ok" });
  };
  for (const f of db.list("factures")) {
    if (invoiceRemaining(db, f) > 0 && ["emise", "partielle"].includes(f.status))
      push({ id: f.id, date: f.dueDate, line: "ventes", title: `Encaisser ${f.number} · ${money(invoiceRemaining(db, f), { round: true })}`, who: nameOf("clients", f.client), href: `/factures/${f.id}` });
  }
  for (const f of db.list("factures-fournisseurs")) {
    if (supplierInvoiceRemaining(db, f) > 0)
      push({ id: f.id, date: f.dueDate, line: "finance", title: `Payer ${f.supplierRef || f.number} · ${money(supplierInvoiceRemaining(db, f), { round: true })}`, who: nameOf("fournisseurs", f.fournisseur), href: `/factures-fournisseurs/${f.id}` });
  }
  for (const a of db.list("achats")) {
    if (["envoye", "confirme"].includes(a.status)) push({ id: a.id, date: a.expectedDate, line: "achats", title: `Réception ${a.number}`, who: nameOf("fournisseurs", a.fournisseur), href: `/achats/${a.id}` });
  }
  for (const l of db.list("livraisons")) {
    if (["a_preparer", "prete"].includes(l.status)) push({ id: l.id, date: l.date, line: "stock", title: `Expédier ${l.number}`, who: nameOf("clients", l.client), href: `/livraisons/${l.id}` });
  }
  for (const c of db.list("commandes")) {
    if (["confirmee", "en_preparation"].includes(c.status)) push({ id: c.id, date: c.deliveryDate, line: "ventes", title: `Livrer ${c.number}`, who: nameOf("clients", c.client), href: `/commandes/${c.id}` });
  }
  for (const d of db.list("devis")) {
    if (d.status === "envoye" && d.validUntil >= addDays(T, -3)) push({ id: d.id, date: d.validUntil, line: "ventes", title: `Relancer devis ${d.number}`, who: nameOf("clients", d.client), href: `/devis/${d.id}` });
  }
  for (const t of db.list("taches")) {
    if (t.status !== "termine" && t.due) push({ id: t.id, date: t.due, line: "projets", title: t.title, who: nameOf("employes", t.assignee), href: `/taches/${t.id}` });
  }
  for (const o of db.list("fabrications")) {
    if (["confirme", "en_cours", "brouillon"].includes(o.status)) push({ id: o.id, date: o.plannedDate, line: "fabrication", title: `Produire ${o.qty} × ${nameOf("articles", o.product)}`, who: nameOf("employes", o.responsible), href: `/fabrications/${o.id}` });
  }
  for (const e of db.list("equipements")) {
    if (e.nextMaintenance) push({ id: e.id, date: e.nextMaintenance, line: "fabrication", title: `Maintenance ${e.name}`, who: e.location || "", href: `/equipements/${e.id}` });
  }
  for (const c of db.list("conges")) {
    if (c.status !== "refuse" && c.start >= T) push({ id: c.id, date: c.start, line: "equipe", title: `Absence ${c.days} j (${c.type === "cp" ? "congés" : c.type})`, who: nameOf("employes", c.employe), href: `/conges/${c.id}` });
  }
  for (const ev of db.list("evenements")) {
    if (ev.date >= T) push({ id: ev.id, date: ev.date, time: ev.time, line: "projets", title: ev.title, who: nameOf("clients", ev.client) || ev.location || "", href: `/evenements/${ev.id}` });
  }
  // Les retards anciens restent visibles mais limités
  return out
    .filter((d) => d.delay >= -90)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time || "").localeCompare(b.time || ""));
}

// ——— Alertes (cloche) ———
export interface Alert {
  id: string;
  tone: Tone;
  line: LineKey;
  title: string;
  detail: string;
  href: string;
}

export function alerts(db: DBView): Alert[] {
  const T = todayISO();
  const out: Alert[] = [];
  const overdue = db.list("factures").filter((f) => invoiceRemaining(db, f) > 0 && isOverdue(f.dueDate));
  if (overdue.length)
    out.push({
      id: "overdue",
      tone: "danger",
      line: "ventes",
      title: `${plural(overdue.length, "facture en retard", "factures en retard")}`,
      detail: `${money(overdue.reduce((s, f) => s + invoiceRemaining(db, f), 0))} à relancer`,
      href: "/factures?statut=retard",
    });
  const low = lowStockArticles(db);
  if (low.length)
    out.push({ id: "stock", tone: "warning", line: "stock", title: `${plural(low.length, "article sous le seuil", "articles sous le seuil")}`, detail: low.slice(0, 3).map((a) => a.name).join(", "), href: "/inventaire?alerte=1" });
  const ffSoon = db.list("factures-fournisseurs").filter((f) => supplierInvoiceRemaining(db, f) > 0 && f.dueDate <= addDays(T, 7));
  if (ffSoon.length)
    out.push({ id: "ff", tone: "info", line: "achats", title: `${plural(ffSoon.length, "facture fournisseur à payer", "factures fournisseurs à payer")} sous 7 j`, detail: money(ffSoon.reduce((s, f) => s + supplierInvoiceRemaining(db, f), 0)), href: "/factures-fournisseurs" });
  const ffToValidate = db.list("factures-fournisseurs").filter((f) => f.status === "a_valider");
  if (ffToValidate.length)
    out.push({ id: "ffv", tone: "info", line: "achats", title: `${plural(ffToValidate.length, "facture fournisseur à valider", "factures fournisseurs à valider")}`, detail: "Bon à payer en attente", href: "/factures-fournisseurs?statut=a_valider" });
  const leaves = db.list("conges").filter((c) => c.status === "demande");
  if (leaves.length) out.push({ id: "leave", tone: "accent", line: "equipe", title: `${plural(leaves.length, "demande d'absence", "demandes d'absence")} à valider`, detail: "Équipe", href: "/conges?statut=demande" });
  const ndf = db.list("notes-de-frais").filter((n) => n.status === "soumise");
  if (ndf.length) out.push({ id: "ndf", tone: "accent", line: "finance", title: `${plural(ndf.length, "note de frais", "notes de frais")} à approuver`, detail: money(ndf.reduce((s, n) => s + (Number(n.amountTTC) || 0), 0)), href: "/notes-de-frais?statut=soumise" });
  const maint = db.list("equipements").filter((e) => e.nextMaintenance && e.nextMaintenance <= addDays(T, 14));
  if (maint.length) out.push({ id: "maint", tone: "warning", line: "fabrication", title: `${plural(maint.length, "maintenance à prévoir", "maintenances à prévoir")}`, detail: maint.map((e) => e.name).join(", "), href: "/equipements" });
  const urgent = db.list("sav").filter((t) => ["nouveau", "en_cours"].includes(t.status) && ["urgente", "haute"].includes(t.priority));
  if (urgent.length) out.push({ id: "sav", tone: "danger", line: "projets", title: `${plural(urgent.length, "ticket SAV prioritaire", "tickets SAV prioritaires")}`, detail: urgent.map((t) => t.subject).join(", "), href: "/sav" });
  return out;
}

// ——— Résumé du jour ———
export function dailyBrief(db: DBView, k: Kpis): string[] {
  const out: string[] = [];
  const T = todayISO();
  if (k.revenueMonth > 0)
    out.push(
      `Vous avez facturé ${money(k.revenueMonth, { round: true })} HT ce mois-ci${
        k.revenueTrend ? `, ${k.revenueTrend > 0 ? "+" : ""}${Math.round(k.revenueTrend)} % par rapport au mois dernier à date` : ""
      }.`,
    );
  if (k.overdueCount) out.push(`${plural(k.overdueCount, "facture attend", "factures attendent")} une relance, pour ${money(k.overdue, { round: true })}.`);
  if (k.lowStock.length) out.push(`${k.lowStock[0].name}${k.lowStock.length > 1 ? ` et ${k.lowStock.length - 1} autre(s) article(s)` : ""} passe(nt) sous le seuil d'alerte.`);
  const todayEvents = db.list("evenements").filter((e) => e.date === T);
  if (todayEvents.length) out.push(`Aujourd'hui : ${todayEvents.map((e) => `${e.time ?? ""} ${e.title}`.trim()).join(", ")}.`);
  if (!out.length) out.push("Tout roule : aucune alerte sur le réseau aujourd'hui.");
  return out;
}

export function monthlySeries(db: DBView, months = 12): { month: string; revenue: number; expenses: number }[] {
  return lastMonths(months).map((m) => ({ month: m, revenue: revenueForMonth(db, m), expenses: expensesForMonth(db, m) }));
}

/** Contexte compact envoyé à l'IA (jamais de données inutiles). */
export function aiSnapshot(db: DBView, settings: Settings): string {
  const k = computeKpis(db);
  const T = todayISO();
  const lines: string[] = [];
  lines.push(`Entreprise : ${settings.company.name || "(non renseignée)"} — ${settings.company.activity || ""}`);
  lines.push(`Utilisateur : ${settings.user.name} (${settings.user.role}). Date du jour : ${T} (${fdate(T)}).`);
  lines.push(
    `Indicateurs : CA HT du mois ${money(k.revenueMonth)} (mois précédent ${money(k.revenuePrevMonth)}), à encaisser ${money(k.receivable)} dont en retard ${money(k.overdue)} (${k.overdueCount} factures), dettes fournisseurs ${money(k.payable)}, trésorerie totale ${money(k.cash)}, pipeline ${money(k.pipeline)} (pondéré ${money(k.pipelineWeighted)}), valeur du stock ${money(k.stockValue)}, commandes en cours ${k.openOrders}.`,
  );
  const overdue = db
    .list("factures")
    .filter((f) => invoiceRemaining(db, f) > 0 && isOverdue(f.dueDate))
    .slice(0, 8)
    .map((f) => `${f.number} (${db.get("clients", f.client)?.name ?? "?"}, reste ${money(invoiceRemaining(db, f))}, échue le ${f.dueDate}, id ${f.id})`);
  if (overdue.length) lines.push(`Factures en retard : ${overdue.join(" ; ")}`);
  if (k.lowStock.length) {
    const sm = stockMap(db.list("mouvements"));
    lines.push(`Stock sous le seuil : ${k.lowStock.map((a) => `${a.name} (${sm.get(a.id) ?? 0} ${a.unit}, seuil ${a.minStock}, id ${a.id})`).join(" ; ")}`);
  }
  const series = monthlySeries(db, 6);
  lines.push(`CA HT des 6 derniers mois : ${series.map((s) => `${s.month} ${Math.round(s.revenue)} €`).join(", ")}.`);
  const top = new Map<string, number>();
  for (const f of db.list("factures")) if (f.status !== "brouillon" && f.status !== "annulee") top.set(f.client, (top.get(f.client) || 0) + (Number(f.totalHT) || 0));
  lines.push(
    `Top clients (CA HT) : ${[...top.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id, v]) => `${db.get("clients", id)?.name ?? "?"} ${Math.round(v)} €`)
      .join(", ")}.`,
  );
  const deps = departures(db, 7).slice(0, 10);
  if (deps.length) lines.push(`Prochaines échéances : ${deps.map((d) => `${d.date} ${d.title} (${d.who})`).join(" ; ")}`);
  const openQuotes = db.list("devis").filter((d) => ["brouillon", "envoye"].includes(d.status));
  if (openQuotes.length) lines.push(`Devis ouverts : ${openQuotes.map((d) => `${d.number} ${db.get("clients", d.client)?.name ?? ""} ${money(d.totalHT)} HT (${d.status})`).join(" ; ")}`);
  void docTotals;
  return lines.join("\n");
}
