// « Où allez-vous ? » — moteur de recherche et d'intention local (instantané, hors ligne).
// Il comprend : les stations, les fiches, la création (« nouvelle facture pour X »),
// les filtres (« factures en retard », « devis de Café Lumière », « factures de ce mois »).
// Si la demande reste ambiguë, on passe la main à l'IA (l'Aiguilleur).
import type { DBView, LineKey, Rec } from "./types";
import { STATIONS } from "./lines";
import { COLLECTION_MAP, getCollection, newRecordLabel, statusOptions } from "./schema";
import { norm } from "./format";

export interface SearchResult {
  id: string;
  kind: "station" | "create" | "record" | "filter";
  label: string;
  hint?: string;
  href: string;
  line: LineKey;
  icon: string;
  score: number;
}

const CREATE_VERBS = new Set([
  "nouveau", "nouvelle", "nouvel", "nouveaux", "creer", "cree", "creation", "ajouter", "ajoute", "ajout", "faire", "fais", "saisir", "saisie",
  "enregistrer", "emettre", "etablir", "rediger", "preparer", "lancer", "poser", "declarer", "new", "nveau", "nvelle", "add", "creez", "edite", "editer",
]);
const STOP = new Set([
  "le", "la", "les", "un", "une", "des", "de", "du", "d", "pour", "a", "au", "aux", "en", "mon", "ma", "mes", "sur", "avec", "et", "l", "je", "j",
  "veux", "voudrais", "aller", "va", "vers", "ouvrir", "ouvre", "voir", "afficher", "affiche", "montre", "moi", "me", "page", "liste", "tous", "toutes",
  "tout", "qui", "que", "quoi", "est", "sont", "il", "y", "chez", "svp", "stp", "merci", "s", "c", "the", "of", "dans",
]);
const PERIODS: { words: string[]; value: string; label: string }[] = [
  { words: ["aujourd", "aujourdhui", "jour"], value: "jour", label: "aujourd'hui" },
  { words: ["semaine"], value: "semaine", label: "cette semaine" },
  { words: ["dernier", "precedent"], value: "mois-dernier", label: "le mois dernier" },
  { words: ["mois"], value: "mois", label: "ce mois-ci" },
  { words: ["annee", "an", "exercice"], value: "annee", label: "cette année" },
];
const STATUS_SYNONYMS: Record<string, string[]> = {
  retard: ["retard", "impaye", "impayee", "impayes", "impayees", "echue", "echues", "echu", "relancer", "relance"],
  ouvert: ["ouvert", "ouverte", "ouvertes", "encaisser", "attente", "payer", "regler", "due", "dues", "restant"],
};

const stem = (t: string) => (t.length > 3 ? t.replace(/(es|s|x)$/, "") : t);
export const tokenize = (q: string) => norm(q).split(/[^a-z0-9]+/).filter(Boolean);

function wordMatch(token: string, words: string[]): boolean {
  const st = stem(token);
  return words.some((w) => {
    const sw = stem(w);
    return sw === st || (st.length >= 3 && sw.startsWith(st)) || (sw.length >= 4 && st.startsWith(sw));
  });
}

function stationWords(keywords: string[] | undefined, label: string): string[] {
  return [label, ...(keywords || [])].flatMap((k) => tokenize(k));
}

const SEARCHABLE = [
  "clients", "fournisseurs", "articles", "employes", "devis", "commandes", "factures", "avoirs", "livraisons", "achats", "receptions",
  "factures-fournisseurs", "projets", "taches", "sav", "opportunites", "candidats", "nomenclatures", "fabrications", "equipements", "documents",
  "notes-de-frais", "evenements", "comptes",
];
const ENTITY_COLLS = ["clients", "fournisseurs", "articles", "employes", "projets"];
const PARTNER_FIELD: Record<string, string> = { clients: "client", fournisseurs: "fournisseur", articles: "article", employes: "employe", projets: "projet" };

function haystack(coll: string, r: Rec, db: DBView): string {
  const def = COLLECTION_MAP[coll];
  return norm(
    [def.title(r, db), def.subtitle?.(r, db), r.number, r.ref, r.email, r.supplierRef, r.city, r.contact, r.jobTitle].filter(Boolean).join(" "),
  );
}

interface EntityHit {
  coll: string;
  rec: Rec;
  label: string;
  matched: string[];
  quality: number;
}

function findEntities(tokens: string[], db: DBView): EntityHit[] {
  if (!tokens.length) return [];
  const hits: EntityHit[] = [];
  for (const coll of ENTITY_COLLS) {
    const def = COLLECTION_MAP[coll];
    for (const r of db.list(coll)) {
      const label = def.title(r, db);
      const words = tokenize(label).filter((w) => !STOP.has(w));
      if (!words.length) continue;
      const matched = tokens.filter((t) => t.length >= 2 && wordMatch(t, words));
      if (!matched.length) continue;
      const quality = matched.length / Math.max(words.length, 1) + matched.length * 0.25;
      hits.push({ coll, rec: r, label, matched, quality });
    }
  }
  return hits.sort((a, b) => b.quality - a.quality).slice(0, 3);
}

export function search(query: string, db: DBView, limit = 14): SearchResult[] {
  const all = tokenize(query);
  if (!all.length) return [];
  const wantsCreate = all.some((t) => CREATE_VERBS.has(t));
  const meaningful = all.filter((t) => !STOP.has(t) && !CREATE_VERBS.has(t));
  const results: SearchResult[] = [];
  const seen = new Set<string>();
  const add = (r: SearchResult) => {
    if (seen.has(r.href + r.kind)) return;
    seen.add(r.href + r.kind);
    results.push(r);
  };

  // 1) Stations
  type StationHit = { st: (typeof STATIONS)[number]; score: number; used: string[] };
  const stationHits: StationHit[] = [];
  for (const st of STATIONS) {
    const words = stationWords(st.keywords, st.label);
    const used = meaningful.filter((t) => wordMatch(t, words));
    if (!used.length) continue;
    const labelWords = tokenize(st.label);
    const labelHit = used.some((t) => wordMatch(t, labelWords));
    const score = used.length / Math.max(meaningful.length, 1) + (labelHit ? 0.35 : 0);
    stationHits.push({ st, score, used });
  }
  stationHits.sort((a, b) => b.score - a.score);
  const topStation = stationHits[0];

  // 2) Entités nommées (client, fournisseur, article, salarié, projet) avec les mots restants
  const rest = meaningful.filter((t) => !topStation?.used.includes(t));
  const entities = findEntities(rest.length ? rest : wantsCreate ? [] : meaningful, db);
  const entity = entities[0];

  // 3) Période et statut
  const period = PERIODS.find((p) => p.words.some((w) => all.includes(w)));
  const targetColl = topStation?.st.collection ? getCollection(topStation.st.collection) : undefined;
  let statusParam: { value: string; label: string } | undefined;
  if (targetColl) {
    for (const [val, syns] of Object.entries(STATUS_SYNONYMS)) {
      if ((targetColl.key === "factures" || targetColl.key === "factures-fournisseurs" || (val === "retard" && targetColl.key === "taches")) && all.some((t) => syns.includes(t)))
        statusParam = { value: val, label: val === "retard" ? "en retard" : "à régler" };
    }
    if (!statusParam) {
      for (const o of statusOptions(targetColl)) {
        const ow = tokenize(o.label);
        if (ow.length && ow.every((w) => all.some((t) => stem(t) === stem(w)))) statusParam = { value: o.value, label: o.label.toLowerCase() };
      }
    }
  }

  // 4) Création
  const createColl = targetColl && !targetColl.noCreate ? targetColl : undefined;
  if (wantsCreate && createColl) {
    const partnerField = entity ? PARTNER_FIELD[entity.coll] : undefined;
    const canPrefill = partnerField && createColl.fields.some((f) => f.key === partnerField && f.type === "relation");
    add({
      id: `create-${createColl.key}`,
      kind: "create",
      label: `${newRecordLabel(createColl)}${canPrefill ? ` pour ${entity!.label}` : ""}`,
      hint: "Créer",
      href: `/${createColl.key}/nouveau${canPrefill ? `?${partnerField}=${entity!.rec.id}` : ""}`,
      line: createColl.line,
      icon: "plus",
      score: 2 + (canPrefill ? 0.5 : 0),
    });
  }

  // 5) Filtres combinés (« factures de Café Lumière en retard ce mois »)
  if (targetColl && !wantsCreate && (entity || statusParam || period)) {
    const params = new URLSearchParams(topStation!.st.query || {});
    const parts: string[] = [targetColl.label];
    if (entity) {
      const f = PARTNER_FIELD[entity.coll];
      if (targetColl.fields.some((x) => x.key === f)) {
        params.set(f, entity.rec.id);
        parts.push(`de ${entity.label}`);
      }
    }
    if (statusParam) {
      params.set("statut", statusParam.value);
      parts.push(statusParam.label);
    }
    if (period && targetColl.dateField) {
      params.set("periode", period.value);
      parts.push(period.label);
    }
    if (parts.length > 1)
      add({ id: `filter-${targetColl.key}`, kind: "filter", label: parts.join(" · "), hint: "Filtrer", href: `/${targetColl.key}?${params.toString()}`, line: targetColl.line, icon: "filter", score: 1.9 });
  }

  // 6) Stations
  for (const h of stationHits.slice(0, 5)) {
    add({ id: `st-${h.st.key}`, kind: "station", label: h.st.label, hint: h.st.description, href: h.st.href, line: h.st.line, icon: h.st.icon, score: h.score });
    if (wantsCreate && h !== topStation && h.st.collection && !getCollection(h.st.collection)?.noCreate) {
      const c = getCollection(h.st.collection)!;
      add({ id: `create-${c.key}`, kind: "create", label: newRecordLabel(c), hint: "Créer", href: `/${c.key}/nouveau`, line: c.line, icon: "plus", score: h.score + 0.2 });
    }
  }

  // 7) Fiches
  const recTokens = meaningful.length ? meaningful : all;
  for (const coll of SEARCHABLE) {
    const def = COLLECTION_MAP[coll];
    let n = 0;
    for (const r of db.list(coll)) {
      const hay = haystack(coll, r, db);
      const words = hay.split(/[^a-z0-9]+/);
      const ok = recTokens.every((t) => (t.length <= 2 ? words.includes(t) : hay.includes(t)));
      if (!ok) continue;
      const exactNumber = r.number && norm(r.number) === norm(query);
      add({
        id: `rec-${coll}-${r.id}`,
        kind: "record",
        label: def.title(r, db),
        hint: [def.singular, def.subtitle?.(r, db)].filter(Boolean).join(" · "),
        href: `/${coll}/${r.id}`,
        line: def.line,
        icon: def.icon,
        score: exactNumber ? 3 : 0.7 + recTokens.length * 0.05 - (topStation ? 0.15 : 0),
      });
      if (++n >= 4) break;
    }
  }

  // Raccourci : « nouveau » seul
  if (wantsCreate && !createColl && !results.some((r) => r.kind === "create")) {
    for (const k of ["factures", "devis", "clients", "achats"]) {
      const c = getCollection(k)!;
      add({ id: `create-${k}`, kind: "create", label: newRecordLabel(c), hint: "Créer", href: `/${k}/nouveau`, line: c.line, icon: "plus", score: 0.5 });
    }
  }

  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Vrai si la requête ressemble à une question / demande complexe pour l'IA. */
export function looksLikeQuestion(query: string, results: SearchResult[]): boolean {
  const q = norm(query);
  const words = tokenize(query);
  if (/\?$/.test(query.trim())) return true;
  if (/^(combien|quel|quelle|quels|quelles|pourquoi|comment|qui|quand|est-ce|est ce|resume|analyse|explique|compare|aide|peux|pourrais|calcule)/.test(q)) return true;
  if (words.length >= 7 && (!results.length || results[0].score < 1.5)) return true;
  return !results.length;
}
