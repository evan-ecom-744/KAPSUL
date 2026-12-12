// « À valider » : tout ce que l'ERP a préparé tout seul. L'utilisateur n'a plus qu'à valider.
import type { ActionCtx, DBView, LineKey, Rec } from "./types";
import { getCollection } from "./schema";
import { invoiceRemaining, isOverdue, stockOf, supplierInvoiceRemaining } from "./calc";
import { lowStockArticles } from "./insights";
import { addDays, fdate, money, plural, round2, todayISO } from "./format";

export interface InboxItem {
  id: string;
  module: LineKey;
  icon: string;
  title: string;
  detail: string;
  tag?: string;
  actionLabel: string;
  /** Action exécutée en un clic ; sinon le bouton ouvre href. */
  run?: (ctx: ActionCtx) => void | Promise<void>;
  href: string;
  /** Sans risque : peut être validé en lot (« Valider les sûres »). */
  safe: boolean;
}

const nameOf = (db: DBView, coll: string, id?: string) => {
  const r = id ? db.get(coll, id) : undefined;
  if (!r) return "";
  return coll === "employes" ? `${r.firstName ?? ""} ${r.lastName ?? ""}`.trim() : String(r.name || r.title || r.number || "");
};

function runSchemaAction(coll: string, key: string, rec: Rec) {
  return (ctx: ActionCtx) => getCollection(coll)?.actions?.find((a) => a.key === key)?.run(rec, ctx);
}

export function inboxItems(db: DBView): InboxItem[] {
  const T = todayISO();
  const out: InboxItem[] = [];

  // Factures fournisseurs à valider (bon à payer)
  for (const f of db.list("factures-fournisseurs").filter((x) => x.status === "a_valider")) {
    const matched = !!(f.origin?.id || f.achat);
    out.push({
      id: `ffv-${f.id}`,
      module: "achats",
      icon: "file-text",
      title: `Facture ${nameOf(db, "fournisseurs", f.fournisseur)} · ${money(f.totalTTC)}`,
      detail: matched ? `Rapprochée de ${f.origin?.number || "la commande"} · montants conformes` : `Échéance ${fdate(f.dueDate)} · à vérifier`,
      tag: matched ? "Rapprochée" : undefined,
      actionLabel: "Valider",
      run: runSchemaAction("factures-fournisseurs", "validate", f),
      href: `/factures-fournisseurs/${f.id}`,
      safe: matched,
    });
  }

  // Relances clients
  const overdue = db.list("factures").filter((f) => invoiceRemaining(db, f) > 0 && isOverdue(f.dueDate) && ["emise", "partielle"].includes(f.status));
  if (overdue.length) {
    const total = round2(overdue.reduce((s, f) => s + invoiceRemaining(db, f), 0));
    out.push({
      id: "relances",
      module: "ventes",
      icon: "bell-ring",
      title: `Relancer ${plural(overdue.length, "facture en retard", "factures en retard")} · ${money(total, { round: true })}`,
      detail: (() => {
        const names = [...new Set(overdue.map((f) => nameOf(db, "clients", f.client)))];
        return names.slice(0, 3).join(", ") + (names.length > 3 ? ` et ${names.length - 3} autre(s)` : "");
      })(),
      actionLabel: "Voir et relancer",
      href: "/factures?statut=retard",
      safe: false,
    });
  }

  // Réapprovisionnement
  for (const a of lowStockArticles(db).filter((x) => x.type !== "fabrique").slice(0, 4)) {
    const stock = stockOf(db, a.id);
    const min = Number(a.minStock) || 0;
    const qty = Math.max(min, Math.ceil(min * 2 - stock));
    const pending = db.list("achats").some((p) => ["brouillon", "envoye", "confirme"].includes(p.status) && (p.lines || []).some((l: Rec) => l.articleId === a.id));
    if (pending) continue;
    out.push({
      id: `reorder-${a.id}`,
      module: "stock",
      icon: "package",
      title: `Commander ${qty} ${a.unit || "u"} de ${a.name}`,
      detail: `Stock ${stock} · seuil ${min}${a.fournisseur ? ` · chez ${nameOf(db, "fournisseurs", a.fournisseur)}` : ""}`,
      actionLabel: "Créer le bon",
      run: (ctx) => {
        const po = ctx.db.create("achats", {
          fournisseur: a.fournisseur,
          date: T,
          expectedDate: addDays(T, 7),
          status: "brouillon",
          lines: [{ id: `l${Date.now().toString(36)}`, articleId: a.id, label: a.name, qty, unit: a.unit, price: Number(a.purchasePrice) || 0, discount: 0, vat: Number(a.vat) || 20 }],
          notes: "Préparé automatiquement : article sous le seuil d'alerte.",
        });
        ctx.toast(`Bon de commande ${po.number || ""} préparé`, "success");
        ctx.navigate(`/achats/${po.id}`);
      },
      href: `/articles/${a.id}`,
      safe: false,
    });
  }

  // Congés
  for (const c of db.list("conges").filter((x) => x.status === "demande")) {
    const overlaps = db.list("conges").some((o) => o.id !== c.id && o.status === "approuve" && o.start <= c.end && o.end >= c.start);
    out.push({
      id: `leave-${c.id}`,
      module: "equipe",
      icon: "palmtree",
      title: `Absence de ${nameOf(db, "employes", c.employe)} · ${fdate(c.start)} → ${fdate(c.end)}`,
      detail: overlaps ? "Attention : chevauche une autre absence" : `Aucun conflit de planning · ${c.days || "?"} j`,
      actionLabel: "Approuver",
      run: runSchemaAction("conges", "approve", c),
      href: `/conges/${c.id}`,
      safe: !overlaps,
    });
  }

  // Notes de frais
  for (const n of db.list("notes-de-frais").filter((x) => x.status === "soumise")) {
    const small = (Number(n.amountTTC) || 0) <= 150;
    out.push({
      id: `ndf-${n.id}`,
      module: "finance",
      icon: "receipt",
      title: `Note de frais · ${nameOf(db, "employes", n.employe)} · ${money(n.amountTTC)}`,
      detail: `${n.label || "Dépense"}${small ? " · sous le plafond de 150 €" : ""}`,
      actionLabel: "Approuver",
      run: runSchemaAction("notes-de-frais", "approve", n),
      href: `/notes-de-frais/${n.id}`,
      safe: small,
    });
  }

  // Abonnements à facturer
  for (const a of db.list("abonnements").filter((x) => x.status === "actif" && x.nextDate && x.nextDate <= addDays(T, 3))) {
    out.push({
      id: `abo-${a.id}`,
      module: "ventes",
      icon: "repeat",
      title: `Facturer l'abonnement ${a.title || a.number}`,
      detail: `${nameOf(db, "clients", a.client)} · échéance ${fdate(a.nextDate)} · ${money(a.totalTTC)}`,
      actionLabel: "Générer la facture",
      run: runSchemaAction("abonnements", "bill", a),
      href: `/abonnements/${a.id}`,
      safe: false,
    });
  }

  // Livraisons à préparer
  const prep = db.list("livraisons").filter((l) => l.status === "a_preparer");
  if (prep.length)
    out.push({
      id: "prep",
      module: "stock",
      icon: "truck",
      title: `Préparer ${plural(prep.length, "livraison", "livraisons")}`,
      detail: prep
        .slice(0, 3)
        .map((l) => `${l.number} · ${nameOf(db, "clients", l.client)}`)
        .join(", "),
      actionLabel: "Ouvrir",
      href: "/livraisons?statut=a_preparer",
      safe: false,
    });

  // Qualité
  for (const q of db.list("qualite").filter((x) => x.status === "ouverte")) {
    out.push({
      id: `nc-${q.id}`,
      module: "fabrication",
      icon: "shield-alert",
      title: `Non-conformité : ${q.title}`,
      detail: `${q.number || ""} · gravité ${q.severity || "?"}`,
      actionLabel: "Analyser",
      run: runSchemaAction("qualite", "analyse", q),
      href: `/qualite/${q.id}`,
      safe: false,
    });
  }

  // Payables proches
  const ffSoon = db.list("factures-fournisseurs").filter((f) => f.status !== "a_valider" && supplierInvoiceRemaining(db, f) > 0 && f.dueDate && f.dueDate <= addDays(T, 5));
  if (ffSoon.length)
    out.push({
      id: "pay-soon",
      module: "finance",
      icon: "banknote",
      title: `Payer ${plural(ffSoon.length, "facture fournisseur", "factures fournisseurs")} sous 5 jours`,
      detail: money(round2(ffSoon.reduce((s, f) => s + supplierInvoiceRemaining(db, f), 0))),
      actionLabel: "Voir",
      href: "/factures-fournisseurs?statut=ouvert",
      safe: false,
    });
  return out;
}

/** Pastilles de la barre latérale. */
export function stationCounts(view: DBView): Record<string, { n: number; hot?: boolean }> {
  const c: Record<string, { n: number; hot?: boolean }> = {};
  const add = (k: string, n: number, hot?: boolean) => {
    if (n) c[k] = { n, hot };
  };
  add("factures", view.list("factures").filter((f) => ["emise", "partielle"].includes(f.status) && isOverdue(f.dueDate) && invoiceRemaining(view, f) > 0).length, true);
  add("factures-fournisseurs", view.list("factures-fournisseurs").filter((f) => f.status === "a_valider").length);
  add("conges", view.list("conges").filter((x) => x.status === "demande").length);
  add("notes-de-frais", view.list("notes-de-frais").filter((x) => x.status === "soumise").length);
  add("sav", view.list("sav").filter((x) => x.status === "nouveau").length, true);
  add("livraisons", view.list("livraisons").filter((x) => x.status === "a_preparer").length);
  add("qualite", view.list("qualite").filter((x) => x.status === "ouverte").length, true);
  add("a-valider", inboxItems(view).length);
  return c;
}
