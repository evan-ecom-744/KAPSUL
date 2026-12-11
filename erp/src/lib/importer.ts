// Moteur d'import : lecture de tableaux (CSV / Excel), devinette de la collection
// et des colonnes, puis création des fiches dans le bon ordre.
import type { DBView, FieldDef, Rec } from "./types";
import { COLLECTIONS, getCollection } from "./schema";
import { coerceFields, coerceLines, quickCreateData, resolveRelation, type LooseLine } from "./coerce";
import { norm } from "./format";

// ——— Lecture ———
export interface Table {
  headers: string[];
  rows: string[][];
}

/** Petit parseur CSV : séparateur deviné (; , tab |), guillemets gérés. */
export function parseCSV(text: string): string[][] {
  const clean = text.replace(/^﻿/, "");
  const sample = clean.split(/\r?\n/).slice(0, 5).join("\n");
  const seps = [";", ",", "\t", "|"];
  const sep = seps.map((s) => ({ s, n: sample.split(s).length })).sort((a, b) => b.n - a.n)[0].s;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (quoted) {
      if (c === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && clean[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

function cellToString(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return v ? "oui" : "non";
  return String(v).trim();
}

function toTable(raw: string[][]): Table {
  // La ligne d'en-tête est la première ligne « pleine » parmi les 10 premières.
  const head = raw.slice(0, 10).reduce((best, r, i) => (r.filter((c) => c.trim()).length > raw[best].filter((c) => c.trim()).length ? i : best), 0);
  const headers = raw[head].map((h, i) => h.trim() || `Colonne ${i + 1}`);
  const rows = raw.slice(head + 1).map((r) => headers.map((_, i) => (r[i] ?? "").trim()));
  return { headers, rows: rows.filter((r) => r.some(Boolean)) };
}

export function isTableFile(f: File): boolean {
  return /\.(csv|tsv|xlsx|xlsm)$/i.test(f.name) || ["text/csv", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"].includes(f.type);
}
export function isAiReadable(f: File): boolean {
  return /\.(pdf|png|jpe?g|webp|gif|txt|md|eml)$/i.test(f.name) || /^(image\/(png|jpeg|webp|gif)|application\/pdf|text\/plain)$/.test(f.type);
}

export async function readTable(file: File): Promise<Table> {
  if (/\.(xlsx|xlsm)$/i.test(file.name) || file.type.includes("spreadsheetml")) {
    const { readSheet } = await import("read-excel-file/browser");
    const data = await readSheet(file);
    return toTable(data.map((r) => r.map(cellToString)));
  }
  const text = await file.text();
  return toTable(parseCSV(text));
}

// ——— Devinette des colonnes ———
/** Synonymes courants des en-têtes (normalisés, sans accents). */
const SYNONYMS: Record<string, string[]> = {
  name: ["nom", "raison sociale", "societe", "entreprise", "denomination", "designation", "libelle", "produit", "intitule", "client", "fournisseur", "nom complet"],
  title: ["titre", "objet", "intitule", "libelle", "nom"],
  subject: ["sujet", "objet", "titre"],
  email: ["email", "e-mail", "mail", "courriel", "adresse mail", "adresse email"],
  phone: ["telephone", "tel", "tel.", "portable", "mobile", "numero", "fixe"],
  address: ["adresse", "rue", "adresse postale", "adresse 1"],
  zip: ["code postal", "cp", "postal"],
  city: ["ville", "commune", "localite"],
  country: ["pays"],
  siren: ["siren", "siret", "n siren", "n siret", "numero siret"],
  tva: ["tva intracom", "n tva", "numero tva", "tva intracommunautaire", "vat"],
  contact: ["contact", "interlocuteur", "referent"],
  ref: ["reference", "ref", "ref.", "sku", "code article", "code"],
  salePrice: ["prix de vente", "prix", "pv", "prix ht", "tarif", "prix unitaire", "pu ht", "prix vente ht"],
  purchasePrice: ["prix d achat", "pa", "cout", "cout unitaire", "prix achat ht", "cout de revient"],
  vat: ["tva", "taux tva", "taux de tva"],
  category: ["categorie", "famille", "rayon", "type de produit"],
  unit: ["unite", "u"],
  minStock: ["stock mini", "stock minimum", "seuil", "seuil d alerte", "stock min"],
  initialStock: ["stock", "quantite en stock", "stock initial", "qte", "quantite"],
  barcode: ["ean", "code barre", "code-barres", "gencod", "ean13"],
  location: ["emplacement", "lieu", "localisation"],
  firstName: ["prenom"],
  lastName: ["nom de famille", "nom"],
  jobTitle: ["poste", "fonction", "intitule de poste", "metier"],
  department: ["service", "departement", "equipe"],
  hireDate: ["date d entree", "date d embauche", "embauche", "entree"],
  salary: ["salaire", "salaire brut", "remuneration"],
  contract: ["contrat", "type de contrat"],
  weeklyHours: ["heures hebdo", "heures par semaine", "temps de travail"],
  date: ["date", "date operation", "date de l operation", "jour"],
  amount: ["montant", "somme", "total", "montant ttc", "credit", "debit"],
  label: ["libelle", "description", "intitule", "motif"],
  reference: ["reference", "ref", "piece", "n piece"],
  iban: ["iban"],
  notes: ["notes", "remarques", "commentaire", "commentaires", "observations"],
  description: ["description", "details", "detail"],
  position: ["poste", "poste vise"],
  budget: ["budget"],
  paymentTerms: ["delai de paiement", "conditions de paiement", "echeance"],
  serial: ["numero de serie", "serie", "n de serie"],
};

/** Collections proposées à l'import de tableaux (fiches « simples »). */
export const TABLE_TARGETS = ["clients", "fournisseurs", "articles", "employes", "candidats", "paiements", "projets", "taches", "equipements", "opportunites", "evenements", "comptes"];

function scoreHeader(h: string, f: FieldDef): number {
  const n = norm(h).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  if (!n) return 0;
  if (n === norm(f.key) || n === norm(f.label)) return 10;
  const syn = SYNONYMS[f.key] || [];
  if (syn.includes(n)) return 8;
  if (norm(f.label).length > 3 && (n.includes(norm(f.label)) || norm(f.label).includes(n))) return 5;
  if (syn.some((s) => s.length > 3 && (n.includes(s) || s.includes(n)))) return 4;
  return 0;
}

function importableFields(coll: string): FieldDef[] {
  const def = getCollection(coll);
  return def ? def.fields.filter((f) => !f.compute && !f.readonly && f.type !== "lines" && f.type !== "components") : [];
}

/** Pour chaque colonne, le champ le plus probable (ou ""). */
export function guessMapping(coll: string, headers: string[]): string[] {
  const fields = importableFields(coll);
  const used = new Set<string>();
  const scored = headers.map((h, i) => ({ i, best: fields.map((f) => ({ key: f.key, s: scoreHeader(h, f) })).sort((a, b) => b.s - a.s) }));
  const out = headers.map(() => "");
  // On attribue d'abord les correspondances les plus sûres.
  const pairs = scored.flatMap((c) => c.best.filter((b) => b.s > 0).map((b) => ({ i: c.i, key: b.key, s: b.s }))).sort((a, b) => b.s - a.s);
  for (const p of pairs) {
    if (out[p.i] || used.has(p.key)) continue;
    out[p.i] = p.key;
    used.add(p.key);
  }
  // Salariés : « Nom » seul → nom de famille si un prénom est présent.
  if (coll === "employes" && out.includes("firstName")) {
    headers.forEach((h, i) => {
      if (!out[i] && norm(h) === "nom" && !used.has("lastName")) {
        out[i] = "lastName";
        used.add("lastName");
      }
    });
  }
  return out;
}

const COLLECTION_HINTS: Record<string, string[]> = {
  clients: ["client", "clients", "prospect"],
  fournisseurs: ["fournisseur", "fournisseurs", "supplier"],
  articles: ["article", "produit", "catalogue", "stock", "inventaire", "tarif"],
  employes: ["salarie", "employe", "personnel", "rh", "equipe"],
  candidats: ["candidat", "cv", "recrutement"],
  paiements: ["releve", "banque", "operations", "transactions", "compte"],
  projets: ["projet"],
  taches: ["tache", "todo"],
  equipements: ["equipement", "materiel", "machine", "parc"],
  opportunites: ["opportunite", "pipeline", "affaire", "lead"],
  evenements: ["agenda", "rendez", "evenement", "planning"],
};

/** Classe les collections candidates pour un tableau (nom de fichier + en-têtes). */
export function guessCollection(headers: string[], fileName = ""): { collection: string; score: number }[] {
  const fname = norm(fileName);
  return TABLE_TARGETS.map((c) => {
    const map = guessMapping(c, headers);
    const def = getCollection(c)!;
    let score = map.filter(Boolean).length * 3;
    const req = def.fields.filter((f) => f.required && !f.compute);
    if (req.every((f) => map.includes(f.key))) score += 4;
    if ((COLLECTION_HINTS[c] || []).some((h) => fname.includes(h))) score += 6;
    // Indices forts selon les colonnes
    const hs = headers.map(norm).join(" ");
    if (c === "articles" && /(prix|ref|ean|stock|tva)/.test(hs)) score += 3;
    if (c === "employes" && /prenom/.test(hs) && /(poste|salaire|contrat|embauche)/.test(hs)) score += 5;
    if (c === "paiements" && /(debit|credit|montant)/.test(hs) && /date/.test(hs)) score += 4;
    if ((c === "clients" || c === "fournisseurs") && /(siret|siren|raison sociale|adresse)/.test(hs)) score += 2;
    return { collection: c, score };
  }).sort((a, b) => b.score - a.score);
}

// ——— Création ———
export interface ImportResult {
  created: { collection: string; id: string; label: string }[];
  updated: { collection: string; id: string; label: string }[];
  skipped: number;
  errors: string[];
}

interface DBLike {
  create: (c: string, d: Record<string, unknown>) => Rec;
  update: (c: string, id: string, p: Record<string, unknown>) => Rec | undefined;
  view: () => DBView;
}

/** Fiche déjà connue ? (nom, référence, SIREN, e-mail) */
export function findExisting(coll: string, data: Record<string, unknown>, view: DBView): Rec | undefined {
  const def = getCollection(coll);
  if (!def) return undefined;
  const list = view.list(coll);
  const eq = (a: unknown, b: unknown) => a !== undefined && a !== null && a !== "" && norm(a).replace(/\s/g, "") === norm(b).replace(/\s/g, "");
  return list.find((r) => {
    if (data.siren && eq(r.siren, data.siren)) return true;
    if (data.ref && eq(r.ref, data.ref)) return true;
    if (data.email && eq(r.email, data.email)) return true;
    if (data.barcode && eq(r.barcode, data.barcode)) return true;
    if (coll === "employes") return eq(`${r.firstName} ${r.lastName}`, `${data.firstName} ${data.lastName}`);
    if (data.name && eq(r.name, data.name)) return true;
    return false;
  });
}

/** Crée les fiches liées manquantes (ex. fournisseur d'un article) puis renvoie l'id. */
function ensureRelation(f: FieldDef, value: unknown, dbl: DBLike, res: ImportResult): string | undefined {
  if (!f.relation || value === undefined || value === null || String(value).trim() === "") return undefined;
  const found = resolveRelation(f.relation, value, dbl.view());
  if (found) return found.id;
  const quick = quickCreateData(f.relation, String(value));
  if (!quick) return undefined;
  const rec = dbl.create(f.relation, quick);
  const def = getCollection(f.relation);
  res.created.push({ collection: f.relation, id: rec.id, label: def ? def.title(rec, dbl.view()) : String(value) });
  return rec.id;
}

/** Prépare les données d'une fiche à partir de paires texte, en créant les liens manquants. */
export function prepareData(coll: string, pairs: { key: string; value: unknown }[], dbl: DBLike, res: ImportResult, createLinks = true): { data: Record<string, unknown>; unresolved: { key: string; value: unknown }[] } {
  const def = getCollection(coll);
  if (!def) return { data: {}, unresolved: pairs };
  if (createLinks) {
    for (const p of pairs) {
      const f = def.fields.find((x) => x.key === p.key);
      if (f?.type === "relation") {
        const id = ensureRelation(f, p.value, dbl, res);
        if (id) p.value = id;
      }
    }
  }
  return coerceFields(coll, pairs, dbl.view());
}

function missingRequired(coll: string, data: Record<string, unknown>): string[] {
  const def = getCollection(coll);
  if (!def) return [];
  return def.fields.filter((f) => f.required && !f.compute && (data[f.key] === undefined || data[f.key] === "")).map((f) => f.label);
}

/** Import d'un tableau : une ligne = une fiche. */
export function importTable(coll: string, table: Table, mapping: string[], dbl: DBLike, opts: { updateExisting: boolean; extra?: Record<string, unknown> }): ImportResult {
  const res: ImportResult = { created: [], updated: [], skipped: 0, errors: [] };
  const def = getCollection(coll);
  if (!def) return res;
  table.rows.forEach((row, ri) => {
    const pairs = mapping.map((key, i) => ({ key, value: row[i] })).filter((p) => p.key && p.value !== undefined && String(p.value).trim() !== "");
    // Relevé bancaire : débit / crédit → sens + montant
    if (coll === "paiements") {
      const amtIdx = mapping.indexOf("amount");
      const raw = amtIdx >= 0 ? String(row[amtIdx] || "") : "";
      if (raw.trim().startsWith("-")) {
        pairs.push({ key: "direction", value: "sortie" });
        const p = pairs.find((x) => x.key === "amount");
        if (p) p.value = raw.trim().slice(1);
      } else if (!pairs.some((p) => p.key === "direction")) pairs.push({ key: "direction", value: "entree" });
    }
    if (coll === "employes") {
      // « Jeanne Martin » dans une seule colonne Nom
      const fn = pairs.find((p) => p.key === "firstName");
      const ln = pairs.find((p) => p.key === "lastName");
      if (!fn && ln && String(ln.value).includes(" ")) {
        const [first, ...rest] = String(ln.value).split(/\s+/);
        pairs.push({ key: "firstName", value: first });
        ln.value = rest.join(" ");
      }
    }
    const { data } = prepareData(coll, pairs, dbl, res);
    const missing = missingRequired(coll, data);
    if (missing.length) {
      res.skipped++;
      if (res.errors.length < 8) res.errors.push(`Ligne ${ri + 2} : ${missing.join(", ")} manquant`);
      return;
    }
    const existing = findExisting(coll, data, dbl.view());
    if (existing) {
      if (opts.updateExisting) {
        const patch = Object.fromEntries(Object.entries(data).filter(([k, v]) => v !== undefined && v !== "" && (existing[k] === undefined || existing[k] === "" || existing[k] === null)));
        if (Object.keys(patch).length) {
          dbl.update(coll, existing.id, patch);
          res.updated.push({ collection: coll, id: existing.id, label: def.title(existing, dbl.view()) });
        } else res.skipped++;
      } else res.skipped++;
      return;
    }
    const rec = dbl.create(coll, { ...data, ...(opts.extra || {}) });
    res.created.push({ collection: coll, id: rec.id, label: def.title(rec, dbl.view()) });
  });
  return res;
}

// ——— Propositions de l'IA ———
export interface Proposal {
  ref: string;
  collection: string;
  fields: { key: string; value: string }[];
  lines: LooseLine[];
}

export interface Extraction {
  summary: string;
  documentKind: string;
  records: Proposal[];
  warnings: string[];
}

/** Ordre de création : d'abord les fiches de référence, ensuite les documents. */
const ORDER = ["clients", "fournisseurs", "comptes", "employes", "articles", "nomenclatures", "projets", "equipements", "opportunites", "candidats", "devis", "commandes", "achats", "receptions", "livraisons", "factures", "factures-fournisseurs", "avoirs", "notes-de-frais", "paiements", "conges", "taches", "temps", "sav", "evenements", "mouvements", "fabrications"];
export function orderProposals<T extends { collection: string }>(items: T[]): T[] {
  const rank = (c: string) => {
    const i = ORDER.indexOf(c);
    return i < 0 ? 99 : i;
  };
  return [...items].sort((a, b) => rank(a.collection) - rank(b.collection));
}

export const PARTNER_COLLECTIONS = ["clients", "fournisseurs", "articles", "employes", "projets", "comptes", "equipements"];

/** Valeur lisible d'une proposition (pour l'écran de validation). */
export function proposalTitle(p: Proposal): string {
  const get = (k: string) => p.fields.find((f) => f.key === k)?.value;
  if (p.collection === "employes") return [get("firstName"), get("lastName")].filter(Boolean).join(" ") || "Salarié";
  return get("name") || get("title") || get("subject") || get("label") || get("supplierRef") || get("fournisseur") || get("client") || getCollection(p.collection)?.singular || p.collection;
}

/** Crée une proposition. Renvoie la fiche créée (ou existante, si c'est un doublon de référence). */
export function applyProposal(p: Proposal, dbl: DBLike, res: ImportResult, defaultVat: number, extra: Record<string, unknown> = {}): Rec | undefined {
  const def = getCollection(p.collection);
  if (!def || def.noCreate) {
    res.errors.push(`${p.collection} : création non autorisée`);
    return undefined;
  }
  const pairs = p.fields.map((f) => ({ key: f.key, value: f.value }));
  const { data, unresolved } = prepareData(p.collection, pairs, dbl, res);
  if (def.document) {
    const priceSource = ["achats", "receptions", "factures-fournisseurs"].includes(p.collection) ? "purchasePrice" : "salePrice";
    data.lines = coerceLines(p.lines, dbl.view(), priceSource, defaultVat);
  }
  if (PARTNER_COLLECTIONS.includes(p.collection)) {
    const existing = findExisting(p.collection, data, dbl.view());
    if (existing) {
      const patch = Object.fromEntries(Object.entries(data).filter(([k, v]) => v !== undefined && v !== "" && (existing[k] === undefined || existing[k] === "")));
      if (Object.keys(patch).length) {
        dbl.update(p.collection, existing.id, patch);
        res.updated.push({ collection: p.collection, id: existing.id, label: def.title(existing, dbl.view()) });
      }
      return existing;
    }
  }
  const missing = missingRequired(p.collection, data);
  if (missing.length) {
    res.errors.push(`${def.singular} « ${proposalTitle(p)} » : ${missing.join(", ")} manquant`);
    return undefined;
  }
  if (unresolved.length) {
    const todo = unresolved.map((u) => `${def.fields.find((f) => f.key === u.key)?.label || u.key} : ${u.value}`).join(" · ");
    const noteKey = ["notes", "description", "comment"].find((k) => def.fields.some((f) => f.key === k));
    if (noteKey) data[noteKey] = [data[noteKey], `Import IA — à vérifier : ${todo}`].filter(Boolean).join("\n");
  }
  const rec = dbl.create(p.collection, { ...data, ...extra });
  res.created.push({ collection: p.collection, id: rec.id, label: def.title(rec, dbl.view()) });
  return rec;
}

/** Liste des collections qu'on peut proposer à l'IA (hors création interdite). */
export function creatableCollections(): string[] {
  return COLLECTIONS.filter((c) => !c.noCreate).map((c) => c.key);
}
