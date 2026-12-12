// Liens entre les pages : toutes les fiches qui pointent vers une fiche donnée (relations inverses),
// et les documents créés à partir d'elle (« origine »). Sert aux boutons intelligents des fiches.
import type { DBView, LineKey, Rec } from "./types";
import { COLLECTIONS, getCollection } from "./schema";

export interface Backlink {
  key: string;
  collection: string;
  field: string;
  label: string;
  icon: string;
  line: LineKey;
  count: number;
  total?: number;
  href: string;
}

export function backlinks(coll: string, rec: Rec, view: DBView): Backlink[] {
  const out: Backlink[] = [];
  for (const c of COLLECTIONS) {
    for (const f of c.fields) {
      if (f.type !== "relation" || f.relation !== coll || f.compute) continue;
      const items = view.list(c.key).filter((r) => r[f.key] === rec.id);
      if (!items.length) continue;
      const total = c.amountField ? items.reduce((s, r) => s + (Number(r[c.amountField!]) || 0), 0) : undefined;
      out.push({
        key: `${c.key}.${f.key}`,
        collection: c.key,
        field: f.key,
        label: items.length > 1 ? c.label.toLowerCase() : c.singular,
        icon: c.icon,
        line: c.line,
        count: items.length,
        total,
        href: `/${c.key}?${f.key}=${rec.id}`,
      });
    }
  }
  // Documents dérivés (devis → commande → livraison → facture…)
  for (const c of COLLECTIONS) {
    const items = view.list(c.key).filter((r) => (r.origin as { id?: string } | undefined)?.id === rec.id);
    if (!items.length || out.some((o) => o.collection === c.key)) continue;
    out.push({
      key: `${c.key}.origin`,
      collection: c.key,
      field: "origine",
      label: items.length > 1 ? `${c.label.toLowerCase()} créés depuis ce document` : `${c.singular} créé${c.feminine ? "e" : ""} depuis ce document`,
      icon: c.icon,
      line: c.line,
      count: items.length,
      href: items.length === 1 ? `/${c.key}/${items[0].id}` : `/${c.key}?origine=${rec.id}`,
    });
  }
  return out.sort((a, b) => b.count - a.count);
}

/** Fiches liées « vers l'avant » (relations de la fiche elle-même). */
export function forwardLinks(coll: string, rec: Rec, view: DBView): { label: string; href: string; icon: string; line: LineKey; title: string }[] {
  const def = getCollection(coll);
  if (!def) return [];
  const out: { label: string; href: string; icon: string; line: LineKey; title: string }[] = [];
  for (const f of def.fields) {
    if (f.type !== "relation" || !f.relation || !rec[f.key]) continue;
    const t = getCollection(f.relation);
    const r = view.get(f.relation, rec[f.key]);
    if (!t || !r) continue;
    out.push({ label: f.label, href: `/${t.key}/${r.id}`, icon: t.icon, line: t.line, title: t.title(r, view) });
  }
  return out;
}
