// Le « réseau » : chaque pôle de l'entreprise est une ligne, chaque module une station.
import type { LineDef, LineKey, Station } from "./types";
import { COLLECTIONS } from "./schema";

export const LINES: LineDef[] = [
  {
    key: "ventes",
    code: "V",
    name: "Ventes",
    color: "#FF4D1C",
    ink: "#FFFFFF",
    tagline: "Du premier contact à l'encaissement",
    stations: ["clients", "opportunites", "devis", "commandes", "livraisons", "factures", "avoirs", "encaissements", "caisse", "tickets-caisse"],
  },
  {
    key: "achats",
    code: "A",
    name: "Achats",
    color: "#2E5BFF",
    ink: "#FFFFFF",
    tagline: "Approvisionner sans rupture",
    stations: ["fournisseurs", "achats", "receptions", "factures-fournisseurs", "decaissements"],
  },
  {
    key: "stock",
    code: "S",
    name: "Stock",
    color: "#F5B400",
    ink: "#141414",
    tagline: "Chaque article, au bon endroit",
    stations: ["articles", "mouvements", "inventaire"],
  },
  {
    key: "fabrication",
    code: "F",
    name: "Fabrication",
    color: "#10A05A",
    ink: "#FFFFFF",
    tagline: "L'atelier, de la recette au produit fini",
    stations: ["nomenclatures", "fabrications", "equipements"],
  },
  {
    key: "finance",
    code: "€",
    name: "Finance",
    color: "#7A3CF0",
    ink: "#FFFFFF",
    tagline: "Trésorerie, comptabilité, TVA",
    stations: ["tresorerie", "paiements", "comptes", "compta", "tva", "notes-de-frais"],
  },
  {
    key: "equipe",
    code: "E",
    name: "Équipe",
    color: "#FF3D8B",
    ink: "#FFFFFF",
    tagline: "Les personnes qui font tourner la maison",
    stations: ["employes", "conges", "candidats"],
  },
  {
    key: "projets",
    code: "P",
    name: "Projets & SAV",
    color: "#00A5C6",
    ink: "#FFFFFF",
    tagline: "Organiser, livrer, assister",
    stations: ["projets", "taches", "temps", "sav", "agenda", "evenements"],
  },
  {
    key: "bureau",
    code: "D",
    name: "Bureau",
    color: "#141414",
    ink: "#FFFFFF",
    tagline: "Documents, pilotage et réglages",
    stations: ["depot", "documents", "rapports", "parametres"],
  },
];

export const LINE_MAP: Record<LineKey, LineDef> = Object.fromEntries(LINES.map((l) => [l.key, l])) as Record<LineKey, LineDef>;

const CUSTOM_STATIONS: Station[] = [
  {
    key: "encaissements",
    label: "Encaissements",
    href: "/paiements?sens=entree",
    line: "ventes",
    icon: "hand-coins",
    collection: "paiements",
    query: { sens: "entree" },
    keywords: ["encaissement", "encaissements", "reglement client", "argent recu", "paiement recu"],
    description: "Règlements reçus de vos clients.",
  },
  {
    key: "caisse",
    label: "Caisse",
    href: "/caisse",
    line: "ventes",
    icon: "calculator",
    keywords: ["caisse", "point de vente", "pos", "comptoir", "boutique", "vente rapide", "encaisser", "tpe"],
    description: "Point de vente tactile pour la boutique.",
  },
  {
    key: "decaissements",
    label: "Décaissements",
    href: "/paiements?sens=sortie",
    line: "achats",
    icon: "hand-coins",
    collection: "paiements",
    query: { sens: "sortie" },
    keywords: ["decaissement", "reglement fournisseur", "payer fournisseur", "sorties d argent"],
    description: "Règlements effectués à vos fournisseurs.",
  },
  {
    key: "inventaire",
    label: "Inventaire",
    href: "/inventaire",
    line: "stock",
    icon: "clipboard-check",
    keywords: ["inventaire", "comptage", "valorisation stock", "rupture", "reapprovisionnement", "stock bas", "alerte stock"],
    description: "État du stock, alertes de rupture et comptage d'inventaire.",
  },
  {
    key: "tresorerie",
    label: "Trésorerie",
    href: "/tresorerie",
    line: "finance",
    icon: "line-chart",
    keywords: ["tresorerie", "cash", "solde", "banque", "prevision", "cash flow", "argent disponible"],
    description: "Soldes, prévisionnel et flux de trésorerie.",
  },
  {
    key: "compta",
    label: "Comptabilité",
    href: "/compta",
    line: "finance",
    icon: "book-open",
    keywords: ["comptabilite", "journal", "ecritures", "grand livre", "balance", "fec", "expert comptable", "bilan", "plan comptable"],
    description: "Écritures générées automatiquement, balance, export FEC.",
  },
  {
    key: "tva",
    label: "TVA",
    href: "/compta?vue=tva",
    line: "finance",
    icon: "percent",
    keywords: ["tva", "declaration tva", "ca3", "tva collectee", "tva deductible", "taxe"],
    description: "TVA collectée, déductible et à reverser, mois par mois.",
  },
  {
    key: "agenda",
    label: "Agenda",
    href: "/agenda",
    line: "projets",
    icon: "calendar-days",
    keywords: ["agenda", "calendrier", "planning", "semaine", "mois", "echeancier"],
    description: "Tous les rendez-vous, échéances, congés et livraisons sur un calendrier.",
  },
  {
    key: "depot",
    label: "Dépôt IA",
    href: "/depot",
    line: "bureau",
    icon: "sparkles",
    keywords: ["depot", "deposer", "importer", "import", "upload", "scanner", "ocr", "lire un fichier", "fichier", "ia"],
    description: "Déposez un fichier : l'IA le lit et crée tout ce qu'il faut.",
  },
  {
    key: "rapports",
    label: "Rapports",
    href: "/rapports",
    line: "bureau",
    icon: "bar-chart-3",
    keywords: ["rapport", "rapports", "statistiques", "kpi", "tableau de bord", "chiffre d affaires", "analyse", "graphique", "ca", "marge"],
    description: "Chiffre d'affaires, marges, top clients, dépenses.",
  },
  {
    key: "parametres",
    label: "Réglages",
    href: "/parametres",
    line: "bureau",
    icon: "settings",
    keywords: ["parametres", "reglages", "configuration", "entreprise", "siret", "logo", "mentions legales", "sauvegarde", "export"],
    description: "Identité de l'entreprise, mentions légales, sauvegardes.",
  },
];

export const STATIONS: Station[] = [
  ...COLLECTIONS.map<Station>((c) => ({
    key: c.key,
    label: c.label,
    href: `/${c.key}`,
    line: c.line,
    icon: c.icon,
    collection: c.key,
    keywords: c.keywords,
    description: c.description,
  })),
  ...CUSTOM_STATIONS,
];

export const STATION_MAP: Record<string, Station> = Object.fromEntries(STATIONS.map((s) => [s.key, s]));

export function lineStations(line: LineKey): Station[] {
  return LINE_MAP[line].stations.map((k) => STATION_MAP[k]).filter(Boolean);
}

/** Trouve la station active à partir du chemin courant. */
export function stationForPath(pathname: string, search: URLSearchParams | null): Station | undefined {
  const seg = pathname.split("/").filter(Boolean)[0] || "";
  if (!seg) return undefined;
  if (seg === "compta" && search?.get("vue") === "tva") return STATION_MAP.tva;
  if (seg === "paiements") {
    const sens = search?.get("sens");
    if (sens === "entree") return STATION_MAP.encaissements;
    if (sens === "sortie") return STATION_MAP.decaissements;
  }
  if (seg === "imprimer") return undefined;
  return STATION_MAP[seg];
}
