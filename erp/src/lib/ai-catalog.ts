// Descriptions compactes du schéma et de l'annuaire, pour donner du contexte à l'IA.
import type { DBView } from "./types";
import { COLLECTIONS } from "./schema";
import { STATIONS } from "./lines";
import { money, todayISO, ym } from "./format";

/** Schéma des collections (côté serveur : il ne dépend que du code). */
export function schemaCatalog(): string {
  return COLLECTIONS.map((c) => {
    const fields = c.fields
      .filter((f) => !f.compute && !f.readonly)
      .map((f) => {
        let t: string = f.type;
        if (f.type === "select" && f.options) t = `select(${f.options.map((o) => o.value).join("|")})`;
        if (f.type === "relation") t = `relation→${f.relation} (donner le nom)`;
        return `${f.key}:${t}${f.required ? "*" : ""}`;
      })
      .join(", ");
    return `- ${c.key} « ${c.label} »${c.document ? " [document avec lignes]" : ""}${c.noCreate ? " [création interdite]" : ""} : ${fields}`;
  }).join("\n");
}

export function stationsCatalog(): string {
  return STATIONS.map((s) => `${s.href} — ${s.label}`).join("\n");
}

/** Annuaire des fiches principales (côté client, à partir des données locales). */
export function aiDirectory(view: DBView): string {
  const cap = <T,>(arr: T[], n: number) => arr.slice(0, n);
  const out: string[] = [];
  const clients = cap(view.list("clients"), 120).map((c) => `${c.name} (id ${c.id})`);
  if (clients.length) out.push(`Clients : ${clients.join(" ; ")}`);
  const fournisseurs = cap(view.list("fournisseurs"), 60).map((c) => `${c.name} (id ${c.id})`);
  if (fournisseurs.length) out.push(`Fournisseurs : ${fournisseurs.join(" ; ")}`);
  const articles = cap(view.list("articles"), 150).map((a) => `${a.name}${a.ref ? ` [${a.ref}]` : ""} ${money(a.salePrice)} HT/${a.unit || "u"} TVA ${a.vat ?? 20}% (id ${a.id})`);
  if (articles.length) out.push(`Articles : ${articles.join(" ; ")}`);
  const employes = cap(view.list("employes"), 60).map((e) => `${e.firstName} ${e.lastName} – ${e.jobTitle ?? ""} (id ${e.id})`);
  if (employes.length) out.push(`Salariés : ${employes.join(" ; ")}`);
  const projets = cap(view.list("projets"), 40).map((p) => `${p.name} (${p.status}, id ${p.id})`);
  if (projets.length) out.push(`Projets : ${projets.join(" ; ")}`);
  const month = ym(todayISO());
  const pays = view.list("paiements").filter((p) => ym(p.date || "") === month);
  const inSum = pays.filter((p) => p.direction === "entree").reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const outSum = pays.filter((p) => p.direction === "sortie").reduce((s, p) => s + (Number(p.amount) || 0), 0);
  out.push(`Flux du mois en cours : encaissé ${money(inSum)}, décaissé ${money(outSum)}.`);
  return out.join("\n");
}
