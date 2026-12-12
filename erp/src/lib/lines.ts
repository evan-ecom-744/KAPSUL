// Navigation : chaque grand domaine est un module (LineKey), chaque écran une entrée (Station).
import type { LineDef, LineKey, Station } from "./types";
import { COLLECTIONS } from "./schema";

export const LINES: LineDef[] = [
  {
    key: "ventes",
    icon: "shopping-cart",
    code: "V",
    name: "Ventes",
    color: "#2563eb",
    ink: "#FFFFFF",
    tagline: "Du premier contact à l'encaissement",
    stations: ["clients", "contacts", "opportunites", "devis", "commandes", "livraisons", "factures", "avoirs", "abonnements", "encaissements", "caisse", "tickets-caisse", "clotures"],
  },
  {
    key: "achats",
    icon: "truck",
    code: "A",
    name: "Achats",
    color: "#f97316",
    ink: "#FFFFFF",
    tagline: "Approvisionner sans rupture",
    stations: ["fournisseurs", "achats", "receptions", "factures-fournisseurs", "decaissements"],
  },
  {
    key: "stock",
    icon: "package",
    code: "S",
    name: "Stock",
    color: "#d99a06",
    ink: "#FFFFFF",
    tagline: "Chaque article, au bon endroit",
    stations: ["articles", "categories", "entrepots", "mouvements", "inventaire"],
  },
  {
    key: "fabrication",
    icon: "factory",
    code: "P",
    name: "Production",
    color: "#8b5cf6",
    ink: "#FFFFFF",
    tagline: "De la recette au produit fini, qualité comprise",
    stations: ["nomenclatures", "fabrications", "equipements", "qualite"],
  },
  {
    key: "finance",
    icon: "landmark",
    code: "€",
    name: "Finance",
    color: "#10b981",
    ink: "#FFFFFF",
    tagline: "Trésorerie, comptabilité, TVA, immobilisations",
    stations: ["tresorerie", "paiements", "comptes", "compta", "tva", "notes-de-frais", "immobilisations"],
  },
  {
    key: "equipe",
    icon: "users",
    code: "RH",
    name: "Ressources humaines",
    color: "#ec4899",
    ink: "#FFFFFF",
    tagline: "Les personnes qui font tourner la maison",
    stations: ["employes", "conges", "candidats"],
  },
  {
    key: "projets",
    icon: "folder-kanban",
    code: "PR",
    name: "Projets & service",
    color: "#06b6d4",
    ink: "#FFFFFF",
    tagline: "Organiser, livrer, assister",
    stations: ["projets", "taches", "temps", "sav", "evenements"],
  },
  {
    key: "bureau",
    icon: "layout",
    code: "D",
    name: "Pilotage",
    color: "#64748b",
    ink: "#FFFFFF",
    tagline: "Documents, analyses, conformité et réglages",
    stations: ["a-valider", "depot", "documents", "agenda", "visuels", "rapports", "conformite", "parametres"],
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
    line: "bureau",
    icon: "calendar-days",
    keywords: ["agenda", "calendrier", "planning", "semaine", "mois", "echeancier"],
    description: "Tous les rendez-vous, échéances, congés et livraisons sur un calendrier.",
  },
  {
    key: "a-valider",
    label: "À valider",
    href: "/a-valider",
    line: "bureau",
    icon: "inbox",
    keywords: ["a valider", "a faire", "taches du jour", "approbation", "validation", "boite de reception", "en attente"],
    description: "Tout ce que l'ERP a préparé pour vous : il ne reste qu'à valider.",
  },
  {
    key: "visuels",
    label: "Visuels",
    href: "/visuels",
    line: "bureau",
    icon: "pie-chart",
    keywords: ["visuel", "visuels", "power bi", "graphique", "dashboard", "tableau de bord", "rapport personnalise", "camembert", "histogramme", "analyse", "bi"],
    description: "Créez vos propres graphiques et rapports interactifs, comme dans Power BI.",
  },
  {
    key: "conformite",
    label: "Conformité & sécurité",
    href: "/conformite",
    line: "bureau",
    icon: "shield-check",
    keywords: ["conformite", "securite", "rgpd", "legal", "loi", "audit", "journal d audit", "nf525", "anti fraude", "facture electronique", "mentions legales", "archivage", "sauvegarde"],
    description: "Contrôles légaux, RGPD, journal d'audit infalsifiable, sauvegardes.",
  },
  {
    key: "depot",
    label: "Documents reçus",
    href: "/depot",
    line: "bureau",
    icon: "sparkles",
    keywords: ["depot", "deposer", "importer", "import", "upload", "scanner", "ocr", "lire un fichier", "fichier", "ia"],
    description: "Déposez ou glissez un fichier : l'IA le lit et crée tout ce qu'il faut.",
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
    label: "Paramètres",
    href: "/parametres",
    line: "bureau",
    icon: "settings",
    keywords: ["parametres", "reglages", "configuration", "entreprise", "siret", "logo", "mentions legales", "sauvegarde", "export", "theme", "couleur", "couleurs", "utilisateurs", "droits", "mot de passe", "code pin", "excel"],
    description: "Entreprise, apparence et couleurs, utilisateurs et droits, données et Excel.",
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
