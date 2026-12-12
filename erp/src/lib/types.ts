// Types centraux de l'ERP « Réseau » (nom de code)

export type ID = string;

/** Un enregistrement générique : toutes les collections partagent ce socle. */
export interface Rec {
  id: ID;
  createdAt: string;
  updatedAt: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any;
}

export type LineKey = "ventes" | "achats" | "stock" | "fabrication" | "finance" | "equipe" | "projets" | "bureau";

export type Tone = "neutral" | "info" | "success" | "warning" | "danger" | "accent" | "muted";

export type FieldType =
  | "text"
  | "textarea"
  | "number"
  | "money"
  | "percent"
  | "date"
  | "time"
  | "email"
  | "phone"
  | "url"
  | "select"
  | "relation"
  | "boolean"
  | "lines"
  | "components"
  | "tags"
  | "rating"
  | "hours";

export interface Option {
  value: string;
  label: string;
  tone?: Tone;
}

/** Vue en lecture seule sur la base, passée aux champs calculés. */
export interface DBView {
  list(collection: string): Rec[];
  get(collection: string, id: ID | undefined | null): Rec | undefined;
}

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: Option[];
  /** Les valeurs de la liste déroulante sont des nombres (ex : taux de TVA). */
  numeric?: boolean;
  relation?: string;
  relationFilter?: (r: Rec) => boolean;
  placeholder?: string;
  help?: string;
  default?: unknown | (() => unknown);
  /** Largeur dans la grille du formulaire (sur 6 colonnes). */
  span?: 2 | 3 | 4 | 6;
  section?: string;
  /** Champ calculé : jamais saisi, toujours affiché. */
  compute?: (r: Rec, db: DBView) => unknown;
  /** Type d'affichage du champ calculé. */
  readonly?: boolean;
  hidden?: boolean;
  createOnly?: boolean;
  showIf?: (r: Partial<Rec>) => boolean;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
}

export interface DocLine {
  id: string;
  articleId?: string;
  label: string;
  qty: number;
  unit?: string;
  price: number;
  discount?: number;
  vat: number;
}

export interface PromptOptions {
  title: string;
  description?: string;
  fields: FieldDef[];
  values?: Record<string, unknown>;
  submitLabel?: string;
}

export interface ActionCtx {
  db: {
    create: (collection: string, data: Record<string, unknown>) => Rec;
    update: (collection: string, id: ID, patch: Record<string, unknown>) => Rec | undefined;
    remove: (collection: string, id: ID) => void;
    get: (collection: string, id: ID | undefined | null) => Rec | undefined;
    list: (collection: string) => Rec[];
  };
  navigate: (path: string) => void;
  toast: (message: string, tone?: Tone) => void;
  prompt: (opts: PromptOptions) => Promise<Record<string, unknown> | null>;
  confirm: (message: string) => Promise<boolean>;
  openModal: (kind: string, payload: unknown) => void;
}

export interface RecordAction {
  key: string;
  label: string;
  icon?: string;
  primary?: boolean;
  danger?: boolean;
  when?: (r: Rec, db: DBView) => boolean;
  run: (r: Rec, ctx: ActionCtx) => void | Promise<void>;
}

export interface DocumentSpec {
  partner: "client" | "fournisseur";
  partnerField: "client" | "fournisseur";
  /** Prix utilisé par défaut pour les lignes. */
  priceSource: "salePrice" | "purchasePrice";
  printable?: boolean;
  /** Titre imprimé (FACTURE, DEVIS…). */
  printTitle?: string;
  /** Date d'échéance / validité affichée. */
  dueField?: string;
  dueLabel?: string;
}

export interface CollectionDef {
  key: string;
  label: string;
  singular: string;
  feminine?: boolean;
  line: LineKey;
  icon: string;
  description: string;
  fields: FieldDef[];
  columns: string[];
  title: (r: Rec, db: DBView) => string;
  subtitle?: (r: Rec, db: DBView) => string;
  numbering?: { prefix: string };
  statusField?: string;
  kanban?: boolean;
  document?: DocumentSpec;
  keywords?: string[];
  actions?: RecordAction[];
  defaultSort?: { key: string; dir: "asc" | "desc" };
  amountField?: string;
  dateField?: string;
  /** Collections liées affichées sur la fiche. */
  related?: { collection: string; field: string; label: string }[];
  beforeSave?: (data: Record<string, unknown>, db: DBView, isNew: boolean) => Record<string, unknown>;
  afterCreate?: (r: Rec, ctx: ActionCtx, raw: Record<string, unknown>) => void;
  /** Ne pas proposer « Nouveau » (ex : créé depuis la caisse). */
  noCreate?: boolean;
  /** Filtres rapides affichés en haut de la liste (le premier en grand onglets). */
  facets?: string[];
}

export interface Station {
  key: string;
  label: string;
  href: string;
  line: LineKey;
  icon: string;
  collection?: string;
  /** Filtre de liste appliqué (ex : sens=entree). */
  query?: Record<string, string>;
  keywords?: string[];
  description?: string;
}

export interface LineDef {
  key: LineKey;
  icon: string;
  code: string;
  name: string;
  color: string;
  ink: string;
  tagline: string;
  stations: string[];
}

export interface CompanySettings {
  name: string;
  legalForm: string;
  capital: string;
  siren: string;
  siret: string;
  tva: string;
  naf: string;
  rcs: string;
  address: string;
  zip: string;
  city: string;
  country: string;
  email: string;
  phone: string;
  website: string;
  iban: string;
  bic: string;
  bank: string;
  activity: string;
  logo?: string;
}

export interface Settings {
  company: CompanySettings;
  invoice: {
    paymentTermsDays: number;
    latePenalty: string;
    footer: string;
    defaultNote: string;
    vatOnDebits: boolean;
    defaultVat: number;
    vatExempt: boolean;
  };
  user: { name: string; role: string };
}

// ——— Personnalisation (mode Studio) ———
export type ThemeKey = "horizon" | "aurore" | "ocean" | "emeraude" | "corail" | "graphite" | "nuit";

export interface CustomField {
  key: string;
  label: string;
  type: FieldType;
  options?: Option[];
  section?: string;
  span?: 2 | 3 | 4 | 6;
}

export interface FormLayout {
  order?: string[];
  hidden?: string[];
  labels?: Record<string, string>;
  spans?: Record<string, 2 | 3 | 4 | 6>;
  sections?: Record<string, string>;
  /** Colonnes affichées dans la liste. */
  columns?: string[];
}

export interface Customization {
  fields: Record<string, CustomField[]>;
  layout: Record<string, FormLayout>;
}

export interface DashWidget {
  id: string;
  type: string;
  size: 3 | 4 | 6 | 8 | 12;
  /** Visuel épinglé depuis l'onglet Visuels. */
  ref?: { report: string; visual: string };
}

export interface Favorite {
  href: string;
  label: string;
  icon?: string;
}

export interface Prefs {
  theme: ThemeKey;
  density: "confort" | "compact";
  dashboard: DashWidget[] | null;
  favorites: Favorite[];
  blob: { name: string; hidden: boolean; x: number | null; y: number | null };
  tipsSeen: string[];
}

// ——— Visuels (rapports façon Power BI) ———
export type VisualType =
  | "column"
  | "bar"
  | "stacked"
  | "line"
  | "area"
  | "pie"
  | "donut"
  | "funnel"
  | "gauge"
  | "card"
  | "table"
  | "matrix"
  | "scatter"
  | "treemap"
  | "slicer"
  | "text";
export type Agg = "sum" | "avg" | "count" | "distinct" | "min" | "max";

export interface VisualValue {
  field: string;
  agg: Agg;
}

export interface VisualFilter {
  field: string;
  op: "eq" | "neq" | "gt" | "lt" | "contains" | "period";
  value: string;
}

export interface VisualSpec {
  id: string;
  type: VisualType;
  title: string;
  table: string;
  x: number;
  y: number;
  w: number;
  h: number;
  category?: string;
  legend?: string;
  values: VisualValue[];
  filters?: VisualFilter[];
  sort?: "value-desc" | "value-asc" | "label";
  top?: number;
  showLabels?: boolean;
  showLegend?: boolean;
  palette?: string;
  text?: string;
  target?: number;
}

export interface ReportPage {
  id: string;
  name: string;
  visuals: VisualSpec[];
}

export interface VisualReport {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  pages: ReportPage[];
}

// ——— Sécurité ———
export type Role = "admin" | "comptable" | "commercial" | "logistique" | "rh" | "lecture";
export type Access = "none" | "read" | "write";

export interface AppUser {
  id: string;
  name: string;
  email?: string;
  role: Role;
  pinHash?: string;
  active: boolean;
}

export interface SecuritySettings {
  lockEnabled: boolean;
  autoLockMinutes: number;
  currentUserId: string;
  /** Dernière sauvegarde téléchargée. */
  lastBackup?: string;
}

export interface AuditEntry {
  id: string;
  at: string;
  user: string;
  action: string;
  collection?: string;
  recordId?: string;
  label: string;
  changes?: string;
  prev: string;
  hash: string;
}

/** Scellement d'un document fiscal (facture, avoir, ticket, clôture) : chaînage SHA-256. */
export interface FiscalSeal {
  id: string;
  coll: string;
  recId: string;
  number: string;
  date: string;
  ttc: number;
  partner: string;
  at: string;
  prev: string;
  hash: string;
}

export interface Activity {
  id: string;
  at: string;
  verb: "create" | "update" | "delete" | "action" | "import";
  collection: string;
  recordId?: string;
  label: string;
}
