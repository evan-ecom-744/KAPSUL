// Conversion de valeurs « texte » (IA, CSV, URL) vers les types des champs.
import type { DBView, DocLine, FieldDef, Rec } from "./types";
import { getCollection } from "./schema";
import { norm, parseDateLoose, parseNumber, uid } from "./format";

export function recordTitle(coll: string, r: Rec | undefined, view: DBView): string {
  if (!r) return "";
  const def = getCollection(coll);
  return def ? def.title(r, view) : r.name || r.title || r.number || r.id;
}

/** Retrouve une fiche par identifiant, numéro, nom exact ou approché. */
export function resolveRelation(coll: string, value: unknown, view: DBView): Rec | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const v = String(value).trim();
  const list = view.list(coll);
  const byId = view.get(coll, v);
  if (byId) return byId;
  const n = norm(v);
  if (!n) return undefined;
  const exact = list.find(
    (r) => norm(recordTitle(coll, r, view)) === n || (r.number && norm(r.number) === n) || (r.ref && norm(r.ref) === n) || (r.email && norm(r.email) === n) || (r.siren && norm(r.siren).replace(/\s/g, "") === n.replace(/\s/g, "")),
  );
  if (exact) return exact;
  if (n.length < 3) return undefined;
  return list.find((r) => {
    const t = norm(recordTitle(coll, r, view));
    return t.length >= 3 && (t.includes(n) || n.includes(t));
  });
}

/** Champ « titre » pour la création rapide d'une fiche liée. */
export function quickCreateData(coll: string, text: string): Record<string, unknown> | null {
  const def = getCollection(coll);
  if (!def || def.noCreate) return null;
  if (coll === "employes") {
    const [firstName, ...rest] = text.trim().split(/\s+/);
    return { firstName, lastName: rest.join(" ") };
  }
  if (def.fields.some((f) => f.key === "name")) return { name: text.trim() };
  if (def.fields.some((f) => f.key === "title")) return { title: text.trim() };
  if (def.fields.some((f) => f.key === "subject")) return { subject: text.trim() };
  return null;
}

export function coerceValue(f: FieldDef, raw: unknown, view: DBView): unknown {
  if (raw === null || raw === undefined) return undefined;
  if (typeof raw === "string" && raw.trim() === "") return undefined;
  switch (f.type) {
    case "number":
    case "money":
    case "percent":
    case "hours":
    case "rating":
      return typeof raw === "number" ? raw : parseNumber(raw);
    case "date": {
      const d = parseDateLoose(raw);
      return d || undefined;
    }
    case "boolean":
      return typeof raw === "boolean" ? raw : /^(1|true|oui|yes|vrai|x|o)$/i.test(String(raw).trim());
    case "select": {
      const s = String(raw).trim();
      const opt = f.options?.find((o) => o.value === s) || f.options?.find((o) => norm(o.label) === norm(s)) || f.options?.find((o) => norm(o.value) === norm(s));
      if (!opt) {
        if (f.numeric && !isNaN(parseNumber(s))) return parseNumber(s);
        return undefined;
      }
      return f.numeric ? Number(opt.value) : opt.value;
    }
    case "relation": {
      const r = f.relation ? resolveRelation(f.relation, raw, view) : undefined;
      return r?.id;
    }
    case "tags":
      return Array.isArray(raw) ? raw.map(String) : String(raw).split(/[,;]/).map((t) => t.trim()).filter(Boolean);
    case "lines":
    case "components":
      return Array.isArray(raw) ? raw : undefined;
    default:
      return String(raw);
  }
}

export interface LooseLine {
  label?: string;
  article?: string;
  articleId?: string;
  qty?: number | string;
  price?: number | string;
  vat?: number | string;
  unit?: string;
  discount?: number | string;
}

export function coerceLines(lines: LooseLine[] | undefined, view: DBView, priceSource: "salePrice" | "purchasePrice" = "salePrice", defaultVat = 20): DocLine[] {
  if (!lines?.length) return [];
  return lines.map((l) => {
    // Article : explicite (id ou nom choisi dans l'annuaire) ; sinon correspondance exacte du libellé seulement.
    const byLabel = (label: string) => view.list("articles").find((a) => norm(a.name) === norm(label) || (a.ref && norm(a.ref) === norm(label)));
    const art = l.articleId ? view.get("articles", l.articleId) : l.article ? resolveRelation("articles", l.article, view) : l.label ? byLabel(l.label) : undefined;
    const given = l.price !== undefined && l.price !== "" ? parseNumber(l.price) : NaN;
    const price = !isNaN(given) && (given !== 0 || !art) ? given : art ? Number(art[priceSource]) || 0 : 0;
    const vat = l.vat !== undefined && l.vat !== "" ? parseNumber(l.vat) : art ? Number(art.vat) : defaultVat;
    return {
      id: uid(),
      articleId: art?.id,
      label: l.label || art?.name || "",
      qty: l.qty !== undefined && l.qty !== "" ? parseNumber(l.qty) || 1 : 1,
      unit: l.unit || art?.unit || "u",
      price,
      discount: l.discount ? parseNumber(l.discount) : 0,
      vat: isNaN(vat) ? defaultVat : vat,
    };
  });
}

/** Convertit des paires clé/valeur en données prêtes à enregistrer. */
export function coerceFields(coll: string, pairs: { key: string; value: unknown }[], view: DBView): { data: Record<string, unknown>; unresolved: { key: string; value: unknown }[] } {
  const def = getCollection(coll);
  const data: Record<string, unknown> = {};
  const unresolved: { key: string; value: unknown }[] = [];
  if (!def) return { data, unresolved };
  for (const { key, value } of pairs) {
    const f = def.fields.find((x) => x.key === key);
    if (!f || f.compute) continue;
    const v = coerceValue(f, value, view);
    if (v === undefined || (typeof v === "number" && isNaN(v))) {
      if (value !== "" && value !== null && value !== undefined) unresolved.push({ key, value });
      continue;
    }
    data[key] = v;
  }
  return { data, unresolved };
}
