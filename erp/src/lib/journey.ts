// « Trajet du document » : relie devis → commande → livraison → facture → paiement.
import type { DBView, Rec } from "./types";

export interface JourneyStop {
  collection: string;
  label: string;
  docs: Rec[];
  current: boolean;
}

const SALES = [
  { collection: "devis", label: "Devis" },
  { collection: "commandes", label: "Commande" },
  { collection: "livraisons", label: "Livraison" },
  { collection: "factures", label: "Facture" },
  { collection: "paiements", label: "Encaissement" },
];
const PURCHASE = [
  { collection: "achats", label: "Bon de commande" },
  { collection: "receptions", label: "Réception" },
  { collection: "factures-fournisseurs", label: "Facture fournisseur" },
  { collection: "paiements", label: "Règlement" },
];

export function journeyFor(coll: string, rec: Rec, view: DBView): JourneyStop[] | null {
  const chain = SALES.some((s) => s.collection === coll) ? SALES : PURCHASE.some((s) => s.collection === coll) ? PURCHASE : null;
  if (!chain || coll === "paiements") return null;
  const colls = chain.map((c) => c.collection).filter((c) => c !== "paiements");
  const found = new Map<string, Rec>(); // clé : coll:id
  const key = (c: string, id: string) => `${c}:${id}`;

  // Remonter jusqu'à l'origine
  let root: { c: string; r: Rec } = { c: coll, r: rec };
  for (let i = 0; i < 6; i++) {
    const o = root.r.origin as { collection?: string; id?: string } | undefined;
    if (!o?.collection || !o.id || !colls.includes(o.collection)) break;
    const parent = view.get(o.collection, o.id);
    if (!parent) break;
    root = { c: o.collection, r: parent };
  }
  // Redescendre (largeur d'abord)
  const queue: { c: string; r: Rec }[] = [root];
  found.set(key(root.c, root.r.id), root.r);
  while (queue.length) {
    const cur = queue.shift()!;
    for (const c of colls) {
      for (const r of view.list(c)) {
        const o = r.origin as { id?: string } | undefined;
        if (o?.id === cur.r.id && !found.has(key(c, r.id))) {
          found.set(key(c, r.id), r);
          queue.push({ c, r });
        }
      }
    }
  }
  const byColl = (c: string) => [...found.entries()].filter(([k]) => k.startsWith(`${c}:`)).map(([, r]) => r);
  const payKey = chain === SALES ? "facture" : "factureFournisseur";
  const invIds = new Set((chain === SALES ? byColl("factures") : byColl("factures-fournisseurs")).map((r) => r.id));
  const payments = view.list("paiements").filter((p) => invIds.has(p[payKey]));

  return chain.map((s) => ({
    collection: s.collection,
    label: s.label,
    docs: s.collection === "paiements" ? payments : byColl(s.collection),
    current: s.collection === coll,
  }));
}
