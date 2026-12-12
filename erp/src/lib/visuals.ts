// Moteur des Visuels (façon Power BI) : tables, champs, hiérarchie de dates, agrégations,
// filtres, filtrage croisé, et compréhension d'une phrase (« CA par mois en courbe »).
import type { Agg, CollectionDef, DBView, FieldDef, LineKey, Rec, VisualFilter, VisualSpec, VisualType } from "./types";
import { COLLECTIONS, getCollection } from "./schema";
import { effectiveFields } from "./custom";
import { recordTitle } from "./coerce";
import { lineTotal } from "./calc";
import { inPeriod, periodRange } from "./periods";
import { MONTHS_LONG, money, norm, num, uid } from "./format";
import type { Customization } from "./types";

export type VKind = "num" | "cat" | "date" | "text";

export interface VField {
  key: string;
  label: string;
  kind: VKind;
  group: string;
  money?: boolean;
  get: (r: Rec, view: DBView) => unknown;
  /** Libellé d'une valeur de regroupement. */
  label_?: (v: string, view: DBView) => string;
  /** Ordre naturel des valeurs (dates, listes). */
  order?: (v: string) => number | string;
}

export interface VTable {
  key: string;
  label: string;
  icon: string;
  line: LineKey;
  fields: VField[];
  rows: (view: DBView) => Rec[];
}

const NUMERIC = new Set(["money", "number", "percent", "hours", "rating"]);
const MONTHS_SHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

function dateParts(key: string, label: string, get: (r: Rec, v: DBView) => unknown, group: string): VField[] {
  const iso = (r: Rec, v: DBView) => {
    const x = get(r, v);
    return typeof x === "string" && /^\d{4}-\d{2}/.test(x) ? x : "";
  };
  return [
    { key: `${key}@annee`, label: `${label} › Année`, kind: "cat", group, get: (r, v) => iso(r, v).slice(0, 4) || "", order: (s) => s },
    {
      key: `${key}@trimestre`,
      label: `${label} › Trimestre`,
      kind: "cat",
      group,
      get: (r, v) => {
        const d = iso(r, v);
        return d ? `${d.slice(0, 4)}-T${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}` : "";
      },
      label_: (s) => s.replace(/^(\d{4})-T(\d)$/, "T$2 $1"),
      order: (s) => s,
    },
    {
      key: `${key}@mois`,
      label: `${label} › Mois`,
      kind: "cat",
      group,
      get: (r, v) => iso(r, v).slice(0, 7),
      label_: (s) => (/^\d{4}-\d{2}$/.test(s) ? `${MONTHS_SHORT[Number(s.slice(5, 7)) - 1]} ${s.slice(2, 4)}` : s),
      order: (s) => s,
    },
    {
      key: `${key}@moisnom`,
      label: `${label} › Mois (sans année)`,
      kind: "cat",
      group,
      get: (r, v) => iso(r, v).slice(5, 7),
      label_: (s) => MONTHS_LONG[Number(s) - 1] || s,
      order: (s) => s,
    },
    {
      key: `${key}@jour`,
      label: `${label} › Jour`,
      kind: "cat",
      group,
      get: (r, v) => iso(r, v).slice(0, 10),
      label_: (s) => s.split("-").reverse().slice(0, 2).join("/"),
      order: (s) => s,
    },
  ];
}

function fieldToV(def: CollectionDef, f: FieldDef, prefix = "", via?: { key: string; label: string; relation: string }): VField[] {
  const key = prefix + f.key;
  const label = via ? `${via.label} › ${f.label}` : f.label;
  const group = via ? via.label : def.label;
  const raw = (r: Rec, view: DBView): unknown => {
    if (via) {
      const t = view.get(via.relation, r[via.key]);
      if (!t) return undefined;
      return f.compute ? f.compute(t, view) : t[f.key];
    }
    return f.compute ? f.compute(r, view) : r[f.key];
  };
  if (NUMERIC.has(f.type)) return [{ key, label, kind: "num", group, money: f.type === "money", get: (r, v) => Number(raw(r, v)) || 0 }];
  if (f.type === "date") return [{ key, label, kind: "date", group, get: raw }, ...dateParts(key, label, raw, group)];
  if (f.type === "select")
    return [
      {
        key,
        label,
        kind: "cat",
        group,
        get: (r, v) => {
          const x = raw(r, v);
          return x === undefined || x === null ? "" : String(x);
        },
        label_: (s) => f.options?.find((o) => String(o.value) === s)?.label ?? s,
        order: (s) => f.options?.findIndex((o) => String(o.value) === s) ?? 0,
      },
    ];
  if (f.type === "relation" && f.relation) {
    const rel = f.relation;
    return [{ key, label, kind: "cat", group, get: (r, v) => String(raw(r, v) ?? ""), label_: (s, view) => (s ? recordTitle(rel, view.get(rel, s), view) || "?" : "") }];
  }
  if (f.type === "boolean") return [{ key, label, kind: "cat", group, get: (r, v) => (raw(r, v) ? "Oui" : "Non") }];
  if (["text", "email", "phone", "url", "tags", "time"].includes(f.type))
    return [{ key, label, kind: f.type === "text" ? "cat" : "text", group, get: (r, v) => (Array.isArray(raw(r, v)) ? (raw(r, v) as string[]).join(", ") : String(raw(r, v) ?? "")) }];
  return [];
}

const LOOKUP_TYPES = new Set(["select", "text", "relation", "boolean"]);

function collectionTable(def: CollectionDef, custom?: Customization): VTable {
  const fields: VField[] = [];
  const eff = effectiveFields(def, custom).filter((f) => !["lines", "components", "textarea", "file"].includes(f.type));
  for (const f of eff) fields.push(...fieldToV(def, f));
  // Recherche à un niveau : « Client › Ville », « Article › Catégorie »…
  for (const f of eff) {
    if (f.type !== "relation" || !f.relation) continue;
    const t = getCollection(f.relation);
    if (!t) continue;
    for (const tf of effectiveFields(t, custom)) {
      if (!LOOKUP_TYPES.has(tf.type) || tf.compute || tf.key === "name" || tf.key === "notes") continue;
      if (tf.type === "text" && !["city", "country", "zip", "position", "department", "unit", "kind"].includes(tf.key)) continue;
      fields.push(...fieldToV(t, tf, `${f.key}.`, { key: f.key, label: f.label, relation: f.relation }));
    }
  }
  fields.unshift({ key: "__count", label: `Nombre de ${def.label.toLowerCase()}`, kind: "num", group: def.label, get: () => 1 });
  return { key: def.key, label: def.label, icon: def.icon, line: def.line, fields, rows: (view) => view.list(def.key) };
}

/** Tables « lignes » : une ligne par article vendu / acheté (CA par article, par catégorie…). */
function linesTable(coll: string, partner: "client" | "fournisseur"): VTable | null {
  const def = getCollection(coll);
  if (!def) return null;
  const pcoll = partner === "client" ? "clients" : "fournisseurs";
  const g = `Lignes de ${def.label.toLowerCase()}`;
  const rowsCache = new WeakMap<object, Rec[]>();
  const fields: VField[] = [
    { key: "__count", label: "Nombre de lignes", kind: "num", group: g, get: () => 1 },
    { key: "totalHT", label: "Total HT", kind: "num", group: g, money: true, get: (r) => Number(r.totalHT) || 0 },
    { key: "qty", label: "Quantité", kind: "num", group: g, get: (r) => Number(r.qty) || 0 },
    { key: "price", label: "Prix unitaire HT", kind: "num", group: g, money: true, get: (r) => Number(r.price) || 0 },
    { key: "margin", label: "Marge estimée", kind: "num", group: g, money: true, get: (r) => Number(r.margin) || 0 },
    { key: "label", label: "Désignation", kind: "cat", group: g, get: (r) => String(r.label || "") },
    { key: "article", label: "Article", kind: "cat", group: g, get: (r) => String(r.article || ""), label_: (s, v) => (s ? v.get("articles", s)?.name || "?" : "Hors catalogue") },
    { key: "article.category", label: "Article › Catégorie", kind: "cat", group: g, get: (r, v) => String(v.get("articles", r.article)?.category || ""), label_: (s, v) => (s ? v.get("categories", s)?.name || "?" : "Sans catégorie") },
    { key: "vat", label: "Taux de TVA", kind: "cat", group: g, get: (r) => `${r.vat ?? 0}`, label_: (s) => `${s} %` },
    { key: "partner", label: partner === "client" ? "Client" : "Fournisseur", kind: "cat", group: g, get: (r) => String(r.partner || ""), label_: (s, v) => (s ? recordTitle(pcoll, v.get(pcoll, s), v) : "") },
    { key: "partner.city", label: `${partner === "client" ? "Client" : "Fournisseur"} › Ville`, kind: "cat", group: g, get: (r, v) => String(v.get(pcoll, r.partner)?.city || "") },
    { key: "status", label: "Statut du document", kind: "cat", group: g, get: (r) => String(r.status || ""), label_: (s) => def.fields.find((f) => f.key === "status")?.options?.find((o) => o.value === s)?.label ?? s },
    { key: "doc", label: "Document", kind: "cat", group: g, get: (r) => String(r.doc || "") },
  ];
  const dateGet = (r: Rec) => r.date;
  fields.push({ key: "date", label: "Date", kind: "date", group: g, get: dateGet }, ...dateParts("date", "Date", dateGet, g));
  return {
    key: `lignes:${coll}`,
    label: `Lignes de ${def.label.toLowerCase()}`,
    icon: "list",
    line: def.line,
    fields,
    rows: (view) => {
      const src = view.list(coll);
      const hit = rowsCache.get(src);
      if (hit) return hit;
      const out: Rec[] = [];
      for (const d of src) {
        if (coll === "factures" && (d.status === "brouillon" || d.status === "annulee")) continue;
        for (const l of (d.lines as Rec[] | undefined) || []) {
          const ht = lineTotal(l);
          const cost = Number(view.get("articles", l.articleId)?.purchasePrice) || 0;
          out.push({
            id: `${d.id}:${l.id}`,
            createdAt: d.createdAt,
            updatedAt: d.updatedAt,
            doc: d.number || d.id,
            date: d.date,
            status: d.status,
            partner: d[partner],
            article: l.articleId || "",
            label: l.label,
            qty: l.qty,
            price: l.price,
            vat: l.vat,
            totalHT: ht,
            margin: partner === "client" && cost ? Math.round((ht - cost * (Number(l.qty) || 0)) * 100) / 100 : 0,
          });
        }
      }
      rowsCache.set(src, out);
      return out;
    },
  };
}

let tablesCache: { custom: Customization | undefined; tables: VTable[] } | null = null;
export function vtables(custom?: Customization): VTable[] {
  if (tablesCache && tablesCache.custom === custom) return tablesCache.tables;
  const tables: VTable[] = COLLECTIONS.map((d) => collectionTable(d, custom));
  for (const [c, p] of [["factures", "client"], ["devis", "client"], ["commandes", "client"], ["achats", "fournisseur"]] as const) {
    const t = linesTable(c, p);
    if (t) tables.push(t);
  }
  tablesCache = { custom, tables };
  return tables;
}

export function vtable(key: string, custom?: Customization): VTable | undefined {
  return vtables(custom).find((t) => t.key === key);
}

export const AGG_LABELS: Record<Agg, string> = { sum: "Somme", avg: "Moyenne", count: "Nombre", distinct: "Nombre distinct", min: "Minimum", max: "Maximum" };

export const VISUAL_TYPES: { type: VisualType; label: string; icon: string; needs: "cat+val" | "val" | "cat" | "none" | "2val" }[] = [
  { type: "column", label: "Histogramme", icon: "bar-chart-3", needs: "cat+val" },
  { type: "bar", label: "Barres", icon: "bar-chart-h", needs: "cat+val" },
  { type: "stacked", label: "Histogramme empilé", icon: "stacked-chart", needs: "cat+val" },
  { type: "line", label: "Courbe", icon: "line-chart", needs: "cat+val" },
  { type: "area", label: "Aires", icon: "area-chart", needs: "cat+val" },
  { type: "pie", label: "Secteurs", icon: "pie-chart", needs: "cat+val" },
  { type: "donut", label: "Anneau", icon: "donut", needs: "cat+val" },
  { type: "funnel", label: "Entonnoir", icon: "funnel", needs: "cat+val" },
  { type: "treemap", label: "Carte proportionnelle", icon: "layout-grid", needs: "cat+val" },
  { type: "scatter", label: "Nuage de points", icon: "scatter-chart", needs: "2val" },
  { type: "gauge", label: "Jauge", icon: "gauge-chart", needs: "val" },
  { type: "card", label: "Carte (chiffre clé)", icon: "hash", needs: "val" },
  { type: "table", label: "Tableau", icon: "table", needs: "cat" },
  { type: "matrix", label: "Matrice", icon: "grid", needs: "cat+val" },
  { type: "slicer", label: "Segment (filtre)", icon: "list-filter", needs: "cat" },
  { type: "text", label: "Zone de texte", icon: "type", needs: "none" },
];

export const PALETTES: Record<string, string[]> = {
  nova: ["var(--c1)", "var(--c2)", "var(--c3)", "var(--c4)", "var(--c5)", "var(--c6)", "var(--c7)", "var(--c8)"],
  violet: ["#4c1d95", "#6d28d9", "#8b5cf6", "#a78bfa", "#c4b5fd", "#ddd6fe"],
  ocean: ["#0c4a6e", "#0369a1", "#0284c7", "#38bdf8", "#7dd3fc", "#bae6fd"],
  sunset: ["#7c2d12", "#c2410c", "#ea580c", "#fb923c", "#fdba74", "#fed7aa"],
};

// ——— Évaluation ———
export interface Cross {
  /** Clé du champ (ex. "client", "date@mois") et valeur sélectionnée. */
  field: string;
  value: string;
  table: string;
}

export interface VResult {
  cats: { key: string; label: string }[];
  series: { name: string; key: string; values: number[] }[];
  /** Valeur totale (cartes, jauges). */
  total: number;
  money: boolean[];
  rows: number;
  empty: boolean;
}

function matchFilter(f: VisualFilter, field: VField | undefined, r: Rec, view: DBView): boolean {
  if (!field) return true;
  const v = field.get(r, view);
  switch (f.op) {
    case "eq":
      return String(v ?? "") === f.value;
    case "neq":
      return String(v ?? "") !== f.value;
    case "gt":
      return Number(v) > Number(f.value);
    case "lt":
      return Number(v) < Number(f.value);
    case "contains":
      return norm(String(v ?? "")).includes(norm(f.value));
    case "period":
      return inPeriod(typeof v === "string" ? v : undefined, periodRange(f.value));
  }
}

function aggregate(values: number[], agg: Agg, distinctKeys?: Set<string>): number {
  if (agg === "count") return values.length;
  if (agg === "distinct") return distinctKeys?.size ?? 0;
  if (!values.length) return 0;
  if (agg === "sum") return values.reduce((a, b) => a + b, 0);
  if (agg === "avg") return values.reduce((a, b) => a + b, 0) / values.length;
  if (agg === "min") return Math.min(...values);
  return Math.max(...values);
}

/** Lignes d'une table après filtres du visuel et filtres croisés (segments, clics). */
export function filteredRows(spec: VisualSpec, view: DBView, crosses: Cross[], custom?: Customization): { table: VTable | undefined; rows: Rec[] } {
  const t = vtable(spec.table, custom);
  if (!t) return { table: undefined, rows: [] };
  const byKey = new Map(t.fields.map((f) => [f.key, f]));
  const rows = t.rows(view).filter((r) => {
    for (const f of spec.filters || []) if (!matchFilter(f, byKey.get(f.field), r, view)) return false;
    for (const c of crosses) {
      const f = byKey.get(c.field);
      if (!f) continue;
      if (String(f.get(r, view) ?? "") !== c.value) return false;
    }
    return true;
  });
  return { table: t, rows };
}

export function evaluate(spec: VisualSpec, view: DBView, crosses: Cross[] = [], custom?: Customization): VResult {
  const { table, rows } = filteredRows(spec, view, crosses, custom);
  const empty: VResult = { cats: [], series: [], total: 0, money: [], rows: 0, empty: true };
  if (!table) return empty;
  const byKey = new Map(table.fields.map((f) => [f.key, f]));
  const vals = spec.values.length ? spec.values : [{ field: "__count", agg: "sum" as Agg }];
  const valFields = vals.map((v) => byKey.get(v.field));
  const cat = spec.category ? byKey.get(spec.category) : undefined;
  const leg = spec.legend ? byKey.get(spec.legend) : undefined;
  const isMoney = valFields.map((f, i) => !!f?.money && !["count", "distinct"].includes(vals[i].agg));

  const total = aggregate(
    rows.map((r) => Number(valFields[0]?.get(r, view)) || 0),
    vals[0].agg,
    vals[0].agg === "distinct" ? new Set(rows.map((r) => String(valFields[0]?.get(r, view) ?? ""))) : undefined,
  );
  if (!cat) {
    return {
      cats: [{ key: "__all", label: "Total" }],
      series: vals.map((v, i) => ({ name: `${v.agg === "sum" ? "" : AGG_LABELS[v.agg] + " de "}${valFields[i]?.label ?? "?"}`.replace(/^./, (c) => c.toUpperCase()), key: v.field, values: [aggregate(rows.map((r) => Number(valFields[i]?.get(r, view)) || 0), v.agg, v.agg === "distinct" ? new Set(rows.map((r) => String(valFields[i]?.get(r, view) ?? ""))) : undefined)] })),
      total,
      money: isMoney,
      rows: rows.length,
      empty: rows.length === 0,
    };
  }
  // Regroupement par catégorie (et légende)
  const groups = new Map<string, Map<string, Rec[]>>();
  for (const r of rows) {
    const ck = String(cat.get(r, view) ?? "");
    const lk = leg ? String(leg.get(r, view) ?? "") : "__v";
    if (!groups.has(ck)) groups.set(ck, new Map());
    const g = groups.get(ck)!;
    if (!g.has(lk)) g.set(lk, []);
    g.get(lk)!.push(r);
  }
  let catKeys = [...groups.keys()];
  const catValue = (k: string) => {
    const all = [...groups.get(k)!.values()].flat();
    return aggregate(all.map((r) => Number(valFields[0]?.get(r, view)) || 0), vals[0].agg, vals[0].agg === "distinct" ? new Set(all.map((r) => String(valFields[0]?.get(r, view) ?? ""))) : undefined);
  };
  const sort = spec.sort || (cat.order ? "label" : "value-desc");
  if (sort === "label") catKeys.sort((a, b) => (cat.order ? String(cat.order(a)).localeCompare(String(cat.order(b)), "fr", { numeric: true }) : a.localeCompare(b, "fr")));
  else catKeys.sort((a, b) => (sort === "value-asc" ? catValue(a) - catValue(b) : catValue(b) - catValue(a)));
  if (spec.top && spec.top > 0 && catKeys.length > spec.top) catKeys = catKeys.slice(0, spec.top);
  const cats = catKeys.map((k) => ({ key: k, label: k === "" ? "(vide)" : cat.label_ ? cat.label_(k, view) : k }));

  let series: VResult["series"];
  if (leg) {
    const legKeys = [...new Set(rows.map((r) => String(leg.get(r, view) ?? "")))].sort((a, b) => (leg.order ? String(leg.order(a)).localeCompare(String(leg.order(b)), "fr", { numeric: true }) : a.localeCompare(b, "fr")));
    series = legKeys.slice(0, 8).map((lk) => ({
      name: lk === "" ? "(vide)" : leg.label_ ? leg.label_(lk, view) : lk,
      key: lk,
      values: catKeys.map((ck) => {
        const rs = groups.get(ck)?.get(lk) || [];
        return aggregate(rs.map((r) => Number(valFields[0]?.get(r, view)) || 0), vals[0].agg, vals[0].agg === "distinct" ? new Set(rs.map((r) => String(valFields[0]?.get(r, view) ?? ""))) : undefined);
      }),
    }));
  } else {
    series = vals.map((v, i) => ({
      name: `${v.agg === "sum" ? "" : AGG_LABELS[v.agg] + " de "}${valFields[i]?.label ?? "?"}`.replace(/^./, (c) => c.toUpperCase()),
      key: v.field,
      values: catKeys.map((ck) => {
        const rs = [...groups.get(ck)!.values()].flat();
        return aggregate(rs.map((r) => Number(valFields[i]?.get(r, view)) || 0), v.agg, v.agg === "distinct" ? new Set(rs.map((r) => String(valFields[i]?.get(r, view) ?? ""))) : undefined);
      }),
    }));
  }
  return { cats, series, total, money: leg ? [isMoney[0]] : isMoney, rows: rows.length, empty: rows.length === 0 };
}

export function fmtValue(v: number, isMoney: boolean, compact = false): string {
  if (isMoney) {
    if (compact && Math.abs(v) >= 10000) return `${num(Math.round(v / 100) / 10)} k€`;
    return money(v, { round: Math.abs(v) >= 1000 });
  }
  if (compact && Math.abs(v) >= 10000) return `${num(Math.round(v / 100) / 10)} k`;
  return num(Math.round(v * 100) / 100);
}

// ——— Visuels prêts à l'emploi ———
export function newVisual(type: VisualType, table: string, partial: Partial<VisualSpec> = {}): VisualSpec {
  const t = VISUAL_TYPES.find((x) => x.type === type);
  const small = type === "card" || type === "gauge" || type === "slicer";
  return {
    id: uid(),
    type,
    title: partial.title || t?.label || "Visuel",
    table,
    x: 0,
    y: 0,
    w: small ? 3 : type === "table" || type === "matrix" ? 6 : 6,
    h: type === "card" ? 3 : type === "slicer" ? 6 : 7,
    values: [],
    showLabels: true,
    showLegend: true,
    palette: "nova",
    ...partial,
  };
}

/** Place un visuel dans la première zone libre de la grille (12 colonnes). */
export function placeVisual(existing: VisualSpec[], v: VisualSpec): VisualSpec {
  const fits = (x: number, y: number) => existing.every((o) => x + v.w <= o.x || o.x + o.w <= x || y + v.h <= o.y || o.y + o.h <= y);
  for (let y = 0; y < 200; y++) for (let x = 0; x + v.w <= 12; x++) if (fits(x, y)) return { ...v, x, y };
  return { ...v, x: 0, y: Math.max(0, ...existing.map((o) => o.y + o.h)) };
}

export const TEMPLATES: { key: string; label: string; icon: string; description: string; build: () => VisualSpec[] }[] = [
  {
    key: "ventes",
    label: "Ventes",
    icon: "shopping-cart",
    description: "CA par mois, top clients, CA par catégorie, statut des factures",
    build: () => [
      newVisual("card", "factures", { title: "CA facturé TTC", values: [{ field: "totalTTC", agg: "sum" }], filters: [{ field: "status", op: "neq", value: "brouillon" }], x: 0, y: 0, w: 3, h: 3 }),
      newVisual("card", "factures", { title: "Nombre de factures", values: [{ field: "__count", agg: "sum" }], x: 3, y: 0, w: 3, h: 3 }),
      newVisual("card", "clients", { title: "Clients", values: [{ field: "__count", agg: "sum" }], x: 6, y: 0, w: 3, h: 3 }),
      newVisual("slicer", "factures", { title: "Filtrer par client", category: "client", x: 9, y: 0, w: 3, h: 10 }),
      newVisual("column", "factures", { title: "CA HT par mois", category: "date@mois", values: [{ field: "totalHT", agg: "sum" }], sort: "label", x: 0, y: 3, w: 9, h: 7 }),
      newVisual("bar", "lignes:factures", { title: "Top articles vendus (HT)", category: "article", values: [{ field: "totalHT", agg: "sum" }], top: 8, x: 0, y: 10, w: 6, h: 8 }),
      newVisual("donut", "lignes:factures", { title: "CA par catégorie", category: "article.category", values: [{ field: "totalHT", agg: "sum" }], x: 6, y: 10, w: 6, h: 8 }),
    ],
  },
  {
    key: "achats",
    label: "Achats & stock",
    icon: "package",
    description: "Dépenses par fournisseur, valeur du stock par catégorie, mouvements",
    build: () => [
      newVisual("bar", "factures-fournisseurs", { title: "Dépenses par fournisseur", category: "fournisseur", values: [{ field: "totalTTC", agg: "sum" }], top: 8, x: 0, y: 0, w: 6, h: 8 }),
      newVisual("treemap", "articles", { title: "Articles par catégorie", category: "category", values: [{ field: "__count", agg: "sum" }], x: 6, y: 0, w: 6, h: 8 }),
      newVisual("line", "mouvements", { title: "Mouvements de stock par mois", category: "date@mois", values: [{ field: "__count", agg: "sum" }], sort: "label", x: 0, y: 8, w: 12, h: 7 }),
    ],
  },
  {
    key: "finance",
    label: "Trésorerie",
    icon: "landmark",
    description: "Encaissements vs décaissements, modes de paiement",
    build: () => [
      newVisual("stacked", "paiements", { title: "Flux par mois", category: "date@mois", legend: "direction", values: [{ field: "amount", agg: "sum" }], sort: "label", x: 0, y: 0, w: 8, h: 8 }),
      newVisual("pie", "paiements", { title: "Modes de paiement", category: "method", values: [{ field: "amount", agg: "sum" }], x: 8, y: 0, w: 4, h: 8 }),
      newVisual("table", "factures", { title: "Factures par statut", category: "status", values: [{ field: "__count", agg: "sum" }, { field: "totalTTC", agg: "sum" }], x: 0, y: 8, w: 12, h: 6 }),
    ],
  },
  {
    key: "commercial",
    label: "Pipeline commercial",
    icon: "target",
    description: "Opportunités par étape, devis par statut, objectif",
    build: () => [
      newVisual("funnel", "opportunites", { title: "Opportunités par étape", category: "stage", values: [{ field: "amount", agg: "sum" }], sort: "label", x: 0, y: 0, w: 6, h: 8 }),
      newVisual("gauge", "factures", { title: "Objectif de CA (mois)", values: [{ field: "totalHT", agg: "sum" }], filters: [{ field: "date", op: "period", value: "mois" }], target: 20000, x: 6, y: 0, w: 3, h: 8 }),
      newVisual("column", "devis", { title: "Devis par statut", category: "status", values: [{ field: "totalHT", agg: "sum" }], sort: "label", x: 9, y: 0, w: 3, h: 8 }),
    ],
  },
  {
    key: "rh",
    label: "Ressources humaines",
    icon: "users",
    description: "Effectif par service, absences par type",
    build: () => [
      newVisual("donut", "employes", { title: "Effectif par service", category: "department", values: [{ field: "__count", agg: "sum" }], x: 0, y: 0, w: 6, h: 8 }),
      newVisual("column", "conges", { title: "Jours d'absence par type", category: "type", values: [{ field: "days", agg: "sum" }], x: 6, y: 0, w: 6, h: 8 }),
    ],
  },
];

// ——— « Décrire un visuel » : compréhension simple d'une phrase ———
const TYPE_WORDS: [RegExp, VisualType][] = [
  [/camembert|secteur|part|repartition/, "pie"],
  [/anneau|donut/, "donut"],
  [/courbe|evolution|tendance|ligne/, "line"],
  [/aire/, "area"],
  [/barre|classement|top|meilleur/, "bar"],
  [/empil/, "stacked"],
  [/entonnoir|funnel|pipeline/, "funnel"],
  [/jauge|objectif/, "gauge"],
  [/tableau|liste/, "table"],
  [/matrice/, "matrix"],
  [/carte proportion|treemap|mosaique/, "treemap"],
  [/nuage|correlation/, "scatter"],
  [/combien|total|nombre de|chiffre cle|kpi/, "card"],
  [/filtre|segment|slicer/, "slicer"],
];

const MEASURE_WORDS: [RegExp, string, string][] = [
  [/\bca\b|chiffre d.?affaires|vente|facture|revenu/, "factures", "totalHT"],
  [/encaiss|paiement|flux/, "paiements", "amount"],
  [/depense|achat|fournisseur/, "factures-fournisseurs", "totalTTC"],
  [/devis/, "devis", "totalHT"],
  [/commande/, "commandes", "totalHT"],
  [/opportunit|pipeline|prospect/, "opportunites", "amount"],
  [/stock|article|produit/, "articles", "__count"],
  [/client/, "clients", "__count"],
  [/conge|absence/, "conges", "days"],
  [/salarie|employe|effectif/, "employes", "__count"],
  [/heure|temps passe/, "temps", "hours"],
  [/ticket|sav|incident/, "sav", "__count"],
  [/note de frais|frais/, "notes-de-frais", "amountTTC"],
];

export function parseVisual(text: string, custom?: Customization): VisualSpec | null {
  const n = norm(text);
  let table = "factures",
    measure = "totalHT";
  for (const [re, t, m] of MEASURE_WORDS)
    if (re.test(n)) {
      table = t;
      measure = m;
      break;
    }
  let type: VisualType = "column";
  for (const [re, t] of TYPE_WORDS)
    if (re.test(n)) {
      type = t;
      break;
    }
  const t = vtable(table, custom);
  if (!t) return null;
  if (/nombre|combien de/.test(n)) measure = "__count";
  // « par X »
  let category: string | undefined;
  const par = /par ([a-z' ]+?)(?: en | sous | pour | sur |$)/.exec(n + " ");
  const wanted = par?.[1]?.trim();
  if (wanted) {
    if (/^mois/.test(wanted)) category = t.fields.find((f) => f.key.endsWith("@mois"))?.key;
    else if (/^(annee|an)/.test(wanted)) category = t.fields.find((f) => f.key.endsWith("@annee"))?.key;
    else if (/^trimestre/.test(wanted)) category = t.fields.find((f) => f.key.endsWith("@trimestre"))?.key;
    else if (/^jour/.test(wanted)) category = t.fields.find((f) => f.key.endsWith("@jour"))?.key;
    else if (/^(article|produit)/.test(wanted) && ["factures", "devis", "commandes"].includes(table)) {
      return newVisual(type === "column" ? "bar" : type, `lignes:${table}`, { title: text.slice(0, 60), category: "article", values: [{ field: "totalHT", agg: "sum" }], top: 10 });
    } else if (/^categorie/.test(wanted) && ["factures", "devis", "commandes"].includes(table)) {
      return newVisual(type === "column" ? "donut" : type, `lignes:${table}`, { title: text.slice(0, 60), category: "article.category", values: [{ field: "totalHT", agg: "sum" }] });
    } else {
      const words = wanted.split(" ").filter((w) => w.length > 2);
      const f = t.fields.find((x) => x.kind === "cat" && !x.key.includes("@") && words.some((w) => norm(x.label).includes(w)));
      category = f?.key;
    }
  }
  if (!category && !["card", "gauge"].includes(type)) category = t.fields.find((f) => f.key.endsWith("@mois"))?.key;
  const filters: VisualFilter[] = [];
  if (/ce mois/.test(n)) filters.push({ field: "date", op: "period", value: "mois" });
  else if (/cette annee/.test(n)) filters.push({ field: "date", op: "period", value: "annee" });
  else if (/ce trimestre/.test(n)) filters.push({ field: "date", op: "period", value: "trimestre" });
  const topM = /top ?(\d+)/.exec(n);
  return newVisual(type, table, {
    title: text.trim().replace(/^./, (c) => c.toUpperCase()).slice(0, 60),
    category,
    values: [{ field: measure, agg: measure === "__count" ? "sum" : "sum" }],
    filters: filters.filter((f) => t.fields.some((x) => x.key === f.field)),
    top: topM ? Number(topM[1]) : type === "bar" ? 10 : undefined,
    sort: category?.includes("@") ? "label" : undefined,
  });
}
