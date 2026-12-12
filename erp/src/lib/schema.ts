// Schéma déclaratif de l'ERP : chaque collection décrit ses champs, colonnes,
// statuts, actions métier. Les écrans génériques (liste, kanban, fiche) en découlent.
import type { CollectionDef, DBView, FieldDef, Option, Rec } from "./types";
import {
  businessDays,
  docTotals,
  invoicePaid,
  invoiceRemaining,
  isOverdue,
  stockOf,
  supplierInvoiceRemaining,
  withTotals,
} from "./calc";
import { addDays, round2, todayISO } from "./format";
import {
  CASH_CATEGORIES,
  EXPENSE_CATEGORIES,
  NATURE_OPTIONS,
  PAYMENT_METHODS,
  PAYMENT_TERMS,
  PRIORITY,
  UNIT_OPTIONS,
  VAT_OPTIONS,
} from "./options";
import {
  adjustStock,
  billProjectTime,
  derive,
  finishManufacturing,
  hireCandidate,
  postStock,
  registerPayment,
} from "./flows";

// ——— Fabriques de champs ———
type O = Partial<FieldDef>;
const text = (key: string, label: string, o: O = {}): FieldDef => ({ key, label, type: "text", span: 3, ...o });
const area = (key: string, label: string, o: O = {}): FieldDef => ({ key, label, type: "textarea", span: 6, ...o });
const number = (key: string, label: string, o: O = {}): FieldDef => ({ key, label, type: "number", span: 2, ...o });
const moneyF = (key: string, label: string, o: O = {}): FieldDef => ({ key, label, type: "money", span: 2, ...o });
const date = (key: string, label: string, o: O = {}): FieldDef => ({ key, label, type: "date", span: 2, ...o });
const email = (key: string, label = "E-mail", o: O = {}): FieldDef => ({ key, label, type: "email", span: 3, ...o });
const phone = (key: string, label = "Téléphone", o: O = {}): FieldDef => ({ key, label, type: "phone", span: 3, ...o });
const select = (key: string, label: string, options: Option[], o: O = {}): FieldDef => ({
  key,
  label,
  type: "select",
  options,
  span: 2,
  ...o,
});
const rel = (key: string, label: string, relation: string, o: O = {}): FieldDef => ({
  key,
  label,
  type: "relation",
  relation,
  span: 3,
  ...o,
});
const bool = (key: string, label: string, o: O = {}): FieldDef => ({ key, label, type: "boolean", span: 2, ...o });
const computed = (key: string, label: string, type: FieldDef["type"], compute: FieldDef["compute"], o: O = {}): FieldDef => ({
  key,
  label,
  type,
  compute,
  readonly: true,
  hidden: true,
  ...o,
});

const today = () => todayISO();
const name = (db: DBView, coll: string, id: unknown) => {
  const r = db.get(coll, id as string);
  if (!r) return "";
  if (coll === "employes") return `${r.firstName ?? ""} ${r.lastName ?? ""}`.trim();
  return r.name || r.title || r.number || "";
};

// ——— Statuts ———
const S = (value: string, label: string, tone: Option["tone"] = "neutral"): Option => ({ value, label, tone });

const ADDRESS_FIELDS: FieldDef[] = [
  text("address", "Adresse", { span: 6, section: "Coordonnées" }),
  text("zip", "Code postal", { span: 2, section: "Coordonnées" }),
  text("city", "Ville", { span: 2, section: "Coordonnées" }),
  text("country", "Pays", { span: 2, section: "Coordonnées", default: "France" }),
];

const docTotalsFields = (): FieldDef[] => [
  computed("totalHT", "Total HT", "money", (r) => r.totalHT ?? docTotals(r.lines).ht),
  computed("totalTVA", "TVA", "money", (r) => r.totalTVA ?? docTotals(r.lines).tva),
  computed("totalTTC", "Total TTC", "money", (r) => r.totalTTC ?? docTotals(r.lines).ttc),
];

const linesField = (o: O = {}): FieldDef => ({ key: "lines", label: "Lignes", type: "lines", span: 6, section: "Lignes", default: () => [], ...o });

const docBefore = (data: Record<string, unknown>) => withTotals(data);

// ——— Collections ———
export const COLLECTIONS: CollectionDef[] = [
  // ═════════════ VENTES ═════════════
  {
    key: "clients",
    label: "Clients",
    singular: "client",
    line: "ventes",
    icon: "users",
    description: "Votre portefeuille : prospects, clients actifs, particuliers et professionnels.",
    keywords: ["client", "clients", "prospect", "contact", "acheteur", "compte client", "crm", "portefeuille"],
    fields: [
      text("name", "Nom / raison sociale", { required: true, span: 4, section: "Identité" }),
      select("kind", "Type", [S("entreprise", "Entreprise"), S("particulier", "Particulier"), S("administration", "Administration")], {
        default: "entreprise",
        section: "Identité",
      }),
      select("status", "Statut", [S("prospect", "Prospect", "info"), S("client", "Client", "success"), S("inactif", "Inactif", "muted")], {
        default: "client",
        section: "Identité",
      }),
      text("contact", "Interlocuteur", { section: "Identité", span: 2 }),
      text("siren", "SIREN", {
        section: "Identité",
        span: 2,
        help: "Obligatoire sur les factures entre entreprises (réforme facture électronique).",
        showIf: (r) => r.kind !== "particulier",
      }),
      text("tva", "N° TVA intracom.", { section: "Identité", span: 2, showIf: (r) => r.kind !== "particulier" }),
      email("email", "E-mail", { section: "Coordonnées" }),
      phone("phone", "Téléphone", { section: "Coordonnées" }),
      ...ADDRESS_FIELDS,
      select("paymentTerms", "Délai de paiement", PAYMENT_TERMS, { numeric: true, default: 30, section: "Conditions" }),
      { key: "tags", label: "Étiquettes", type: "tags", span: 4, section: "Conditions" },
      bool("consent", "Accepte la prospection", { section: "Conditions", default: false, help: "RGPD : consentement aux offres commerciales (obligatoire pour les particuliers)." }),
      area("notes", "Notes internes", { section: "Conditions" }),
      computed("ca", "CA facturé HT", "money", (r, db) =>
        round2(
          db
            .list("factures")
            .filter((f) => f.client === r.id && f.status !== "brouillon" && f.status !== "annulee")
            .reduce((s, f) => s + (Number(f.totalHT) || 0), 0),
        ),
      ),
      computed("encours", "Encours dû", "money", (r, db) =>
        round2(
          db
            .list("factures")
            .filter((f) => f.client === r.id)
            .reduce((s, f) => s + invoiceRemaining(db, f), 0),
        ),
      ),
    ],
    columns: ["name", "kind", "city", "status", "ca", "encours"],
    title: (r) => r.name || "Sans nom",
    subtitle: (r) => [r.contact, r.city].filter(Boolean).join(" · "),
    statusField: "status",
    defaultSort: { key: "name", dir: "asc" },
    facets: ["kind", "city"],
    related: [
      { collection: "contacts", field: "client", label: "Contacts" },
      { collection: "devis", field: "client", label: "Devis" },
      { collection: "commandes", field: "client", label: "Commandes" },
      { collection: "factures", field: "client", label: "Factures" },
      { collection: "opportunites", field: "client", label: "Opportunités" },
      { collection: "sav", field: "client", label: "Tickets SAV" },
      { collection: "projets", field: "client", label: "Projets" },
    ],
    actions: [
      { key: "quote", label: "Nouveau devis", icon: "file-plus", primary: true, run: (r, c) => c.navigate(`/devis/nouveau?client=${r.id}`) },
      { key: "invoice", label: "Nouvelle facture", icon: "receipt", run: (r, c) => c.navigate(`/factures/nouveau?client=${r.id}`) },
      { key: "opp", label: "Nouvelle opportunité", icon: "target", run: (r, c) => c.navigate(`/opportunites/nouveau?client=${r.id}`) },
    ],
  },
  {
    key: "opportunites",
    label: "Opportunités",
    singular: "opportunité",
    feminine: true,
    line: "ventes",
    icon: "target",
    description: "Pipeline commercial : suivez chaque affaire du premier contact à la signature.",
    keywords: ["opportunite", "pipeline", "affaire", "lead", "prospection", "deal", "vente en cours", "crm"],
    facets: ["source"],
    fields: [
      text("title", "Intitulé de l'affaire", { required: true, span: 4 }),
      rel("client", "Client / prospect", "clients", { span: 2 }),
      moneyF("amount", "Montant estimé HT"),
      number("probability", "Probabilité", { suffix: "%", default: 30, min: 0, max: 100 }),
      select(
        "stage",
        "Étape",
        [
          S("nouveau", "Nouveau", "info"),
          S("qualifie", "Qualifié", "info"),
          S("proposition", "Proposition", "accent"),
          S("negociation", "Négociation", "warning"),
          S("gagne", "Gagné", "success"),
          S("perdu", "Perdu", "muted"),
        ],
        { default: "nouveau" },
      ),
      date("closeDate", "Signature prévue", { default: () => addDays(today(), 30) }),
      rel("owner", "Responsable", "employes", { span: 2 }),
      select("source", "Origine", [
        S("site", "Site web"),
        S("recommandation", "Recommandation"),
        S("salon", "Salon / événement"),
        S("prospection", "Prospection"),
        S("reseaux", "Réseaux sociaux"),
        S("autre", "Autre"),
      ]),
      area("notes", "Notes"),
      computed("weighted", "Montant pondéré", "money", (r) => round2(((Number(r.amount) || 0) * (Number(r.probability) || 0)) / 100)),
    ],
    columns: ["title", "client", "amount", "probability", "closeDate", "stage"],
    title: (r) => r.title || "Opportunité",
    subtitle: (r, db) => name(db, "clients", r.client),
    statusField: "stage",
    kanban: true,
    amountField: "amount",
    dateField: "closeDate",
    actions: [
      {
        key: "quote",
        label: "Créer le devis",
        icon: "file-plus",
        primary: true,
        when: (r) => r.stage !== "perdu",
        run: (r, c) => c.navigate(`/devis/nouveau?client=${r.client || ""}&opportunite=${r.id}`),
      },
      {
        key: "won",
        label: "Marquer gagnée",
        icon: "trophy",
        when: (r) => r.stage !== "gagne",
        run: (r, c) => {
          c.db.update("opportunites", r.id, { stage: "gagne", probability: 100 });
          c.toast("Bravo, affaire gagnée !", "success");
        },
      },
      {
        key: "lost",
        label: "Marquer perdue",
        icon: "x-circle",
        when: (r) => r.stage !== "perdu" && r.stage !== "gagne",
        run: (r, c) => {
          c.db.update("opportunites", r.id, { stage: "perdu", probability: 0 });
          c.toast("Affaire classée perdue", "info");
        },
      },
    ],
  },
  {
    key: "devis",
    label: "Devis",
    singular: "devis",
    line: "ventes",
    icon: "file-text",
    description: "Propositions commerciales chiffrées, transformables en commande ou facture en un clic.",
    keywords: ["devis", "proposition", "offre", "chiffrage", "estimation", "cotation", "quote"],
    facets: ["client"],
    numbering: { prefix: "DEV" },
    document: {
      partner: "client",
      partnerField: "client",
      priceSource: "salePrice",
      printable: true,
      printTitle: "Devis",
      dueField: "validUntil",
      dueLabel: "Valable jusqu'au",
    },
    fields: [
      text("number", "Numéro", { readonly: true, span: 2, placeholder: "Attribué à l'enregistrement" }),
      rel("client", "Client", "clients", { required: true, span: 4 }),
      date("date", "Date", { default: today }),
      date("validUntil", "Valable jusqu'au", { default: () => addDays(today(), 30) }),
      select(
        "status",
        "Statut",
        [
          S("brouillon", "Brouillon", "muted"),
          S("envoye", "Envoyé", "info"),
          S("accepte", "Accepté", "success"),
          S("refuse", "Refusé", "danger"),
          S("expire", "Expiré", "warning"),
        ],
        { default: "brouillon" },
      ),
      linesField(),
      area("notes", "Message au client", { section: "Conditions", placeholder: "Conditions particulières, délais, remarques…" }),
      ...docTotalsFields(),
    ],
    columns: ["number", "client", "date", "validUntil", "totalHT", "totalTTC", "status"],
    title: (r) => r.number || "Devis brouillon",
    subtitle: (r, db) => name(db, "clients", r.client),
    statusField: "status",
    amountField: "totalHT",
    dateField: "date",
    defaultSort: { key: "date", dir: "desc" },
    beforeSave: docBefore,
    actions: [
      {
        key: "send",
        label: "Marquer envoyé",
        icon: "send",
        when: (r) => r.status === "brouillon",
        run: (r, c) => {
          c.db.update("devis", r.id, { status: "envoye" });
          c.toast("Devis marqué comme envoyé", "success");
        },
      },
      {
        key: "accept",
        label: "Accepté par le client",
        icon: "check-circle",
        when: (r) => r.status === "envoye" || r.status === "brouillon",
        run: (r, c) => {
          c.db.update("devis", r.id, { status: "accepte" });
          c.toast("Devis accepté — transformez-le en commande", "success");
        },
      },
      {
        key: "toOrder",
        label: "Transformer en commande",
        icon: "shopping-cart",
        primary: true,
        when: (r) => r.status !== "refuse",
        run: (r, c) => {
          if (r.status !== "accepte") c.db.update("devis", r.id, { status: "accepte" });
          derive(c, "devis", r, "commandes", { date: today(), status: "confirmee", deliveryDate: addDays(today(), 7) }, { message: "Commande créée depuis le devis" });
        },
      },
      {
        key: "toInvoice",
        label: "Facturer directement",
        icon: "receipt",
        when: (r) => r.status !== "refuse",
        run: (r, c) => {
          const cl = c.db.get("clients", r.client);
          derive(c, "devis", r, "factures", {
            date: today(),
            dueDate: addDays(today(), Number(cl?.paymentTerms ?? 30)),
            status: "brouillon",
            nature: "LBPS",
          });
        },
      },
      {
        key: "refuse",
        label: "Refusé",
        icon: "x-circle",
        danger: true,
        when: (r) => r.status === "envoye",
        run: (r, c) => {
          c.db.update("devis", r.id, { status: "refuse" });
          c.toast("Devis classé refusé", "info");
        },
      },
    ],
  },
  {
    key: "commandes",
    label: "Commandes",
    singular: "commande",
    feminine: true,
    line: "ventes",
    icon: "shopping-cart",
    description: "Bons de commande clients : préparation, livraison et facturation.",
    keywords: ["commande", "commande client", "bon de commande client", "order", "vente"],
    facets: ["client"],
    numbering: { prefix: "CMD" },
    document: {
      partner: "client",
      partnerField: "client",
      priceSource: "salePrice",
      printable: true,
      printTitle: "Confirmation de commande",
      dueField: "deliveryDate",
      dueLabel: "Livraison prévue",
    },
    fields: [
      text("number", "Numéro", { readonly: true, span: 2, placeholder: "Automatique" }),
      rel("client", "Client", "clients", { required: true, span: 4 }),
      date("date", "Date", { default: today }),
      date("deliveryDate", "Livraison prévue", { default: () => addDays(today(), 7) }),
      select(
        "status",
        "Statut",
        [
          S("brouillon", "Brouillon", "muted"),
          S("confirmee", "Confirmée", "info"),
          S("en_preparation", "En préparation", "accent"),
          S("livree", "Livrée", "success"),
          S("facturee", "Facturée", "success"),
          S("annulee", "Annulée", "danger"),
        ],
        { default: "confirmee" },
      ),
      text("customerRef", "Réf. client", { span: 3 }),
      text("deliveryAddress", "Adresse de livraison", { span: 3 }),
      linesField(),
      area("notes", "Notes", { section: "Conditions" }),
      ...docTotalsFields(),
    ],
    columns: ["number", "client", "date", "deliveryDate", "totalHT", "status"],
    title: (r) => r.number || "Commande",
    subtitle: (r, db) => name(db, "clients", r.client),
    statusField: "status",
    amountField: "totalHT",
    dateField: "date",
    defaultSort: { key: "date", dir: "desc" },
    beforeSave: docBefore,
    actions: [
      {
        key: "deliver",
        label: "Créer le bon de livraison",
        icon: "truck",
        primary: true,
        when: (r) => ["confirmee", "en_preparation", "brouillon"].includes(r.status),
        run: (r, c) => {
          c.db.update("commandes", r.id, { status: "en_preparation" });
          derive(c, "commandes", r, "livraisons", { date: r.deliveryDate || today(), status: "a_preparer", deliveryAddress: r.deliveryAddress || "" });
        },
      },
      {
        key: "invoice",
        label: "Facturer la commande",
        icon: "receipt",
        when: (r) => r.status !== "facturee" && r.status !== "annulee",
        run: (r, c) => {
          const cl = c.db.get("clients", r.client);
          c.db.update("commandes", r.id, { status: "facturee" });
          derive(c, "commandes", r, "factures", {
            date: today(),
            dueDate: addDays(today(), Number(cl?.paymentTerms ?? 30)),
            status: "brouillon",
            nature: "LB",
            deliveryAddress: r.deliveryAddress || "",
          });
        },
      },
      {
        key: "cancel",
        label: "Annuler",
        icon: "x-circle",
        danger: true,
        when: (r) => !["annulee", "facturee", "livree"].includes(r.status),
        run: async (r, c) => {
          if (await c.confirm(`Annuler la commande ${r.number} ?`)) c.db.update("commandes", r.id, { status: "annulee" });
        },
      },
    ],
  },
  {
    key: "livraisons",
    label: "Livraisons",
    singular: "bon de livraison",
    line: "ventes",
    icon: "truck",
    description: "Bons de livraison : expédition des marchandises et sortie de stock automatique.",
    keywords: ["livraison", "bon de livraison", "bl", "expedition", "envoi", "colis", "transport"],
    numbering: { prefix: "BL" },
    document: { partner: "client", partnerField: "client", priceSource: "salePrice", printable: true, printTitle: "Bon de livraison" },
    fields: [
      text("number", "Numéro", { readonly: true, span: 2, placeholder: "Automatique" }),
      rel("client", "Client", "clients", { required: true, span: 4 }),
      date("date", "Date d'expédition", { default: today }),
      select(
        "status",
        "Statut",
        [S("a_preparer", "À préparer", "warning"), S("prete", "Prête", "info"), S("expediee", "Expédiée", "accent"), S("livree", "Livrée", "success")],
        { default: "a_preparer" },
      ),
      text("carrier", "Transporteur", { span: 2 }),
      text("tracking", "N° de suivi", { span: 2 }),
      text("deliveryAddress", "Adresse de livraison", { span: 6 }),
      linesField(),
      area("notes", "Instructions", { section: "Conditions" }),
      ...docTotalsFields(),
    ],
    columns: ["number", "client", "date", "carrier", "status"],
    title: (r) => r.number || "Livraison",
    subtitle: (r, db) => name(db, "clients", r.client),
    statusField: "status",
    dateField: "date",
    defaultSort: { key: "date", dir: "desc" },
    beforeSave: docBefore,
    kanban: true,
    actions: [
      {
        key: "ship",
        label: "Valider l'expédition",
        icon: "package-check",
        primary: true,
        when: (r) => !r.stockDone,
        run: (r, c) => {
          const n = postStock(c, "livraisons", r, -1, "sortie");
          c.db.update("livraisons", r.id, { status: "expediee" });
          if (r.origin?.collection === "commandes") c.db.update("commandes", r.origin.id, { status: "livree" });
          c.toast(`Expédition validée · ${n} article(s) sorti(s) du stock`, "success");
        },
      },
      {
        key: "delivered",
        label: "Marquer livrée",
        icon: "check-circle",
        when: (r) => r.status === "expediee",
        run: (r, c) => {
          c.db.update("livraisons", r.id, { status: "livree" });
          c.toast("Livraison confirmée", "success");
        },
      },
      {
        key: "invoice",
        label: "Facturer",
        icon: "receipt",
        run: (r, c) => {
          const cl = c.db.get("clients", r.client);
          derive(c, "livraisons", r, "factures", {
            date: today(),
            dueDate: addDays(today(), Number(cl?.paymentTerms ?? 30)),
            status: "brouillon",
            nature: "LB",
            deliveryAddress: r.deliveryAddress || "",
          });
        },
      },
    ],
  },
  {
    key: "factures",
    label: "Factures",
    singular: "facture",
    feminine: true,
    line: "ventes",
    icon: "receipt",
    description: "Factures clients conformes (mentions légales 2026), suivi des règlements et relances.",
    keywords: ["facture", "factures", "facturation", "facture client", "invoice", "impaye", "relance", "creance", "a encaisser"],
    facets: ["paymentMethod", "nature"],
    numbering: { prefix: "FAC" },
    document: {
      partner: "client",
      partnerField: "client",
      priceSource: "salePrice",
      printable: true,
      printTitle: "Facture",
      dueField: "dueDate",
      dueLabel: "Échéance",
    },
    fields: [
      text("number", "Numéro", { readonly: true, span: 2, placeholder: "Automatique" }),
      rel("client", "Client", "clients", { required: true, span: 4 }),
      date("date", "Date de facture", { default: today }),
      date("dueDate", "Échéance", { default: () => addDays(today(), 30) }),
      select(
        "status",
        "Statut",
        [
          S("brouillon", "Brouillon", "muted"),
          S("emise", "Émise", "info"),
          S("partielle", "Partiellement payée", "warning"),
          S("payee", "Payée", "success"),
          S("annulee", "Annulée", "danger"),
        ],
        { default: "brouillon" },
      ),
      select("nature", "Nature de l'opération", NATURE_OPTIONS, { default: "LBPS", span: 2, help: "Mention obligatoire (réforme facture électronique)." }),
      select("paymentMethod", "Mode de règlement", PAYMENT_METHODS, { default: "virement" }),
      text("deliveryAddress", "Adresse de livraison (si différente)", { span: 2 }),
      linesField(),
      area("notes", "Message / conditions", { section: "Conditions" }),
      ...docTotalsFields(),
      computed("paid", "Déjà réglé", "money", (r, db) => invoicePaid(db, r.id)),
      computed("reste", "Reste à payer", "money", (r, db) => invoiceRemaining(db, r)),
    ],
    columns: ["number", "client", "date", "dueDate", "totalTTC", "reste", "status"],
    title: (r) => r.number || "Facture brouillon",
    subtitle: (r, db) => name(db, "clients", r.client),
    statusField: "status",
    amountField: "totalTTC",
    dateField: "date",
    defaultSort: { key: "date", dir: "desc" },
    beforeSave: docBefore,
    actions: [
      {
        key: "issue",
        label: "Émettre la facture",
        icon: "stamp",
        primary: true,
        when: (r) => r.status === "brouillon",
        run: (r, c) => {
          c.db.update("factures", r.id, { status: "emise" });
          c.toast(`Facture ${r.number} émise`, "success");
        },
      },
      {
        key: "pay",
        label: "Enregistrer un paiement",
        icon: "banknote",
        primary: true,
        when: (r, db) => ["emise", "partielle"].includes(r.status) && invoiceRemaining(db, r) > 0,
        run: (r, c) => registerPayment(c, "factures", r),
      },
      {
        key: "remind",
        label: "Relancer le client",
        icon: "bell-ring",
        when: (r, db) => ["emise", "partielle"].includes(r.status) && invoiceRemaining(db, r) > 0,
        run: (r, c) => c.openModal("relance", r),
      },
      {
        key: "credit",
        label: "Créer un avoir",
        icon: "undo-2",
        when: (r) => ["emise", "partielle", "payee"].includes(r.status),
        run: (r, c) =>
          derive(c, "factures", r, "avoirs", { facture: r.id, date: today(), status: "brouillon", reason: "erreur" }, { message: "Avoir créé" }),
      },
      {
        key: "cancel",
        label: "Annuler",
        icon: "x-circle",
        danger: true,
        when: (r) => r.status === "brouillon",
        run: async (r, c) => {
          if (await c.confirm("Annuler ce brouillon de facture ?")) c.db.update("factures", r.id, { status: "annulee" });
        },
      },
    ],
  },
  {
    key: "avoirs",
    label: "Avoirs",
    singular: "avoir",
    line: "ventes",
    icon: "undo-2",
    description: "Notes de crédit : retours, gestes commerciaux, corrections de facturation.",
    keywords: ["avoir", "note de credit", "remboursement client", "retour", "geste commercial"],
    numbering: { prefix: "AV" },
    document: { partner: "client", partnerField: "client", priceSource: "salePrice", printable: true, printTitle: "Avoir" },
    fields: [
      text("number", "Numéro", { readonly: true, span: 2, placeholder: "Automatique" }),
      rel("client", "Client", "clients", { required: true, span: 4 }),
      rel("facture", "Facture d'origine", "factures", { span: 2 }),
      date("date", "Date", { default: today }),
      select("reason", "Motif", [
        S("retour", "Retour marchandise"),
        S("geste", "Geste commercial"),
        S("erreur", "Erreur de facturation"),
        S("annulation", "Annulation"),
      ]),
      select("status", "Statut", [S("brouillon", "Brouillon", "muted"), S("emis", "Émis", "info"), S("rembourse", "Remboursé", "success")], {
        default: "brouillon",
      }),
      linesField(),
      area("notes", "Commentaire", { section: "Conditions" }),
      ...docTotalsFields(),
    ],
    columns: ["number", "client", "facture", "date", "totalTTC", "status"],
    title: (r) => r.number || "Avoir",
    subtitle: (r, db) => name(db, "clients", r.client),
    statusField: "status",
    amountField: "totalTTC",
    dateField: "date",
    beforeSave: docBefore,
    actions: [
      {
        key: "issue",
        label: "Émettre l'avoir",
        icon: "stamp",
        primary: true,
        when: (r) => r.status === "brouillon",
        run: (r, c) => {
          c.db.update("avoirs", r.id, { status: "emis" });
          c.toast("Avoir émis et imputé sur la facture", "success");
        },
      },
    ],
  },
  {
    key: "tickets-caisse",
    label: "Tickets de caisse",
    singular: "ticket de caisse",
    line: "ventes",
    icon: "scan-barcode",
    description: "Historique des ventes comptoir encaissées à la caisse.",
    keywords: ["ticket", "ticket de caisse", "vente comptoir", "vente boutique", "encaissement boutique"],
    numbering: { prefix: "TK" },
    noCreate: true,
    document: { partner: "client", partnerField: "client", priceSource: "salePrice", printable: true, printTitle: "Ticket de caisse" },
    fields: [
      text("number", "Numéro", { readonly: true, span: 2 }),
      date("date", "Date", { default: today }),
      text("time", "Heure", { span: 2 }),
      select("paymentMethod", "Paiement", PAYMENT_METHODS),
      rel("cashier", "Vendeur", "employes", { span: 2 }),
      rel("client", "Client (optionnel)", "clients", { span: 2 }),
      rel("closure", "Clôture Z", "clotures", { span: 2, readonly: true }),
      linesField(),
      ...docTotalsFields(),
    ],
    columns: ["number", "date", "time", "paymentMethod", "totalTTC", "closure"],
    title: (r) => r.number || "Ticket",
    subtitle: (r) => `${r.date ?? ""} ${r.time ?? ""}`,
    amountField: "totalTTC",
    dateField: "date",
    defaultSort: { key: "date", dir: "desc" },
    beforeSave: docBefore,
  },

  // ═════════════ ACHATS ═════════════
  {
    key: "fournisseurs",
    label: "Fournisseurs",
    singular: "fournisseur",
    line: "achats",
    icon: "factory",
    description: "Vos partenaires d'approvisionnement, conditions et coordonnées bancaires.",
    keywords: ["fournisseur", "fournisseurs", "vendeur", "prestataire", "sous-traitant", "approvisionnement"],
    facets: ["category", "city"],
    fields: [
      text("name", "Raison sociale", { required: true, span: 4, section: "Identité" }),
      select(
        "category",
        "Catégorie",
        [
          S("matieres", "Matières premières"),
          S("marchandises", "Marchandises"),
          S("emballages", "Emballages"),
          S("equipement", "Équipement"),
          S("services", "Services"),
          S("energie", "Énergie"),
          S("transport", "Transport"),
          S("autre", "Autre"),
        ],
        { section: "Identité" },
      ),
      text("contact", "Interlocuteur", { span: 2, section: "Identité" }),
      text("siren", "SIREN", { span: 2, section: "Identité" }),
      text("tva", "N° TVA intracom.", { span: 2, section: "Identité" }),
      email("email", "E-mail", { section: "Coordonnées" }),
      phone("phone", "Téléphone", { section: "Coordonnées" }),
      ...ADDRESS_FIELDS,
      text("iban", "IBAN", { span: 4, section: "Règlement" }),
      select("paymentTerms", "Délai de paiement", PAYMENT_TERMS, { numeric: true, default: 30, section: "Règlement" }),
      area("notes", "Notes", { section: "Règlement" }),
      computed("purchases", "Achats HT", "money", (r, db) =>
        round2(
          db
            .list("factures-fournisseurs")
            .filter((f) => f.fournisseur === r.id)
            .reduce((s, f) => s + (Number(f.totalHT) || 0), 0),
        ),
      ),
      computed("toPay", "Reste à payer", "money", (r, db) =>
        round2(
          db
            .list("factures-fournisseurs")
            .filter((f) => f.fournisseur === r.id)
            .reduce((s, f) => s + supplierInvoiceRemaining(db, f), 0),
        ),
      ),
    ],
    columns: ["name", "category", "city", "purchases", "toPay"],
    title: (r) => r.name || "Fournisseur",
    subtitle: (r) => [r.contact, r.city].filter(Boolean).join(" · "),
    defaultSort: { key: "name", dir: "asc" },
    related: [
      { collection: "achats", field: "fournisseur", label: "Bons de commande" },
      { collection: "factures-fournisseurs", field: "fournisseur", label: "Factures" },
      { collection: "articles", field: "fournisseur", label: "Articles fournis" },
    ],
    actions: [
      { key: "po", label: "Nouveau bon de commande", icon: "clipboard-list", primary: true, run: (r, c) => c.navigate(`/achats/nouveau?fournisseur=${r.id}`) },
      { key: "inv", label: "Saisir une facture", icon: "receipt", run: (r, c) => c.navigate(`/factures-fournisseurs/nouveau?fournisseur=${r.id}`) },
    ],
  },
  {
    key: "achats",
    label: "Bons de commande",
    singular: "bon de commande",
    line: "achats",
    icon: "clipboard-list",
    description: "Demandes de prix et commandes fournisseurs, jusqu'à la réception.",
    keywords: ["achat", "achats", "bon de commande", "commande fournisseur", "bc", "demande de prix", "approvisionner", "commander", "reapprovisionnement"],
    facets: ["fournisseur"],
    numbering: { prefix: "BC" },
    document: {
      partner: "fournisseur",
      partnerField: "fournisseur",
      priceSource: "purchasePrice",
      printable: true,
      printTitle: "Bon de commande",
      dueField: "expectedDate",
      dueLabel: "Livraison souhaitée",
    },
    fields: [
      text("number", "Numéro", { readonly: true, span: 2, placeholder: "Automatique" }),
      rel("fournisseur", "Fournisseur", "fournisseurs", { required: true, span: 4 }),
      date("date", "Date", { default: today }),
      date("expectedDate", "Livraison souhaitée", { default: () => addDays(today(), 10) }),
      select(
        "status",
        "Statut",
        [
          S("demande", "Demande de prix", "muted"),
          S("envoye", "Envoyé", "info"),
          S("confirme", "Confirmé", "accent"),
          S("recu", "Reçu", "success"),
          S("facture", "Facturé", "success"),
          S("annule", "Annulé", "danger"),
        ],
        { default: "demande" },
      ),
      linesField(),
      area("notes", "Instructions au fournisseur", { section: "Conditions" }),
      ...docTotalsFields(),
    ],
    columns: ["number", "fournisseur", "date", "expectedDate", "totalHT", "status"],
    title: (r) => r.number || "Bon de commande",
    subtitle: (r, db) => name(db, "fournisseurs", r.fournisseur),
    statusField: "status",
    amountField: "totalHT",
    dateField: "date",
    defaultSort: { key: "date", dir: "desc" },
    beforeSave: docBefore,
    kanban: true,
    actions: [
      {
        key: "send",
        label: "Marquer envoyé",
        icon: "send",
        when: (r) => r.status === "demande",
        run: (r, c) => {
          c.db.update("achats", r.id, { status: "envoye" });
          c.toast("Bon de commande envoyé", "success");
        },
      },
      {
        key: "receive",
        label: "Réceptionner",
        icon: "package-open",
        primary: true,
        when: (r) => ["envoye", "confirme", "demande"].includes(r.status),
        run: (r, c) => {
          c.db.update("achats", r.id, { status: "recu" });
          derive(c, "achats", r, "receptions", { date: today(), status: "attendue", achat: r.id });
        },
      },
      {
        key: "bill",
        label: "Saisir la facture fournisseur",
        icon: "receipt",
        when: (r) => r.status !== "facture" && r.status !== "annule",
        run: (r, c) => {
          const f = c.db.get("fournisseurs", r.fournisseur);
          c.db.update("achats", r.id, { status: "facture" });
          derive(c, "achats", r, "factures-fournisseurs", {
            date: today(),
            dueDate: addDays(today(), Number(f?.paymentTerms ?? 30)),
            status: "a_valider",
            category: "601",
          });
        },
      },
    ],
  },
  {
    key: "receptions",
    label: "Réceptions",
    singular: "réception",
    feminine: true,
    line: "achats",
    icon: "package-open",
    description: "Contrôle des marchandises reçues et entrée en stock automatique.",
    keywords: ["reception", "receptionner", "arrivage", "entree marchandise", "livraison fournisseur"],
    numbering: { prefix: "REC" },
    document: { partner: "fournisseur", partnerField: "fournisseur", priceSource: "purchasePrice", printable: true, printTitle: "Bon de réception" },
    fields: [
      text("number", "Numéro", { readonly: true, span: 2, placeholder: "Automatique" }),
      rel("fournisseur", "Fournisseur", "fournisseurs", { required: true, span: 4 }),
      rel("achat", "Bon de commande", "achats", { span: 2 }),
      date("date", "Date de réception", { default: today }),
      select("status", "Statut", [S("attendue", "Attendue", "warning"), S("recue", "Reçue", "success")], { default: "attendue" }),
      linesField(),
      area("notes", "Réserves / remarques", { section: "Conditions" }),
      ...docTotalsFields(),
    ],
    columns: ["number", "fournisseur", "date", "totalHT", "status"],
    title: (r) => r.number || "Réception",
    subtitle: (r, db) => name(db, "fournisseurs", r.fournisseur),
    statusField: "status",
    dateField: "date",
    defaultSort: { key: "date", dir: "desc" },
    beforeSave: docBefore,
    actions: [
      {
        key: "validate",
        label: "Valider l'entrée en stock",
        icon: "package-check",
        primary: true,
        when: (r) => !r.stockDone,
        run: (r, c) => {
          const n = postStock(c, "receptions", r, 1, "entree");
          c.db.update("receptions", r.id, { status: "recue" });
          c.toast(`Réception validée · ${n} article(s) entré(s) en stock`, "success");
        },
      },
    ],
  },
  {
    key: "factures-fournisseurs",
    label: "Factures fournisseurs",
    singular: "facture fournisseur",
    feminine: true,
    line: "achats",
    icon: "file-input",
    description: "Factures d'achat : validation, échéances, règlements et TVA déductible.",
    keywords: ["facture fournisseur", "factures fournisseurs", "facture d achat", "depense", "charge", "a payer", "dette fournisseur"],
    facets: ["fournisseur", "category"],
    numbering: { prefix: "FF" },
    document: { partner: "fournisseur", partnerField: "fournisseur", priceSource: "purchasePrice", dueField: "dueDate", dueLabel: "Échéance" },
    fields: [
      text("number", "N° interne", { readonly: true, span: 2, placeholder: "Automatique" }),
      rel("fournisseur", "Fournisseur", "fournisseurs", { required: true, span: 4 }),
      text("supplierRef", "N° facture fournisseur", { span: 2 }),
      date("date", "Date de facture", { default: today }),
      date("dueDate", "Échéance", { default: () => addDays(today(), 30) }),
      select(
        "status",
        "Statut",
        [S("a_valider", "À valider", "warning"), S("validee", "Validée", "info"), S("partielle", "Partiellement payée", "accent"), S("payee", "Payée", "success")],
        { default: "a_valider" },
      ),
      select("category", "Nature de charge", EXPENSE_CATEGORIES, { default: "601", span: 2 }),
      linesField(),
      area("notes", "Notes", { section: "Conditions" }),
      ...docTotalsFields(),
      computed("reste", "Reste à payer", "money", (r, db) => supplierInvoiceRemaining(db, r)),
    ],
    columns: ["number", "fournisseur", "supplierRef", "date", "dueDate", "totalTTC", "reste", "status"],
    title: (r) => r.number || "Facture fournisseur",
    subtitle: (r, db) => name(db, "fournisseurs", r.fournisseur),
    statusField: "status",
    amountField: "totalTTC",
    dateField: "date",
    defaultSort: { key: "date", dir: "desc" },
    beforeSave: docBefore,
    actions: [
      {
        key: "validate",
        label: "Valider (bon à payer)",
        icon: "check-circle",
        primary: true,
        when: (r) => r.status === "a_valider",
        run: (r, c) => {
          c.db.update("factures-fournisseurs", r.id, { status: "validee" });
          c.toast("Facture validée — bonne pour paiement", "success");
        },
      },
      {
        key: "pay",
        label: "Payer",
        icon: "banknote",
        primary: true,
        when: (r, db) => r.status !== "a_valider" && supplierInvoiceRemaining(db, r) > 0,
        run: (r, c) => registerPayment(c, "factures-fournisseurs", r),
      },
    ],
  },

  // ═════════════ STOCK ═════════════
  {
    key: "articles",
    label: "Articles",
    singular: "article",
    line: "stock",
    icon: "package",
    description: "Catalogue produits & services : prix, TVA, stock en temps réel, seuils d'alerte.",
    keywords: ["article", "articles", "produit", "produits", "catalogue", "service", "reference", "sku", "prix", "tarif", "stock"],
    fields: [
      text("ref", "Référence", { span: 2, section: "Identité" }),
      text("name", "Désignation", { required: true, span: 4, section: "Identité" }),
      select(
        "type",
        "Type",
        [
          S("stocke", "Produit stocké", "info"),
          S("fabrique", "Produit fabriqué", "success"),
          S("matiere", "Matière première", "warning"),
          S("consommable", "Consommable", "muted"),
          S("service", "Service", "accent"),
        ],
        { default: "stocke", section: "Identité" },
      ),
      rel("category", "Catégorie", "categories", { span: 2, section: "Identité" }),
      select("unit", "Unité", UNIT_OPTIONS, { default: "u", section: "Identité" }),
      moneyF("salePrice", "Prix de vente HT", { section: "Prix" }),
      moneyF("purchasePrice", "Coût d'achat HT", { section: "Prix" }),
      select("vat", "TVA", VAT_OPTIONS, { numeric: true, default: 20, section: "Prix" }),
      number("minStock", "Seuil d'alerte", { section: "Stock", showIf: (r) => r.type !== "service" }),
      number("initialStock", "Stock initial", { section: "Stock", createOnly: true, showIf: (r) => r.type !== "service" }),
      rel("entrepot", "Entrepôt", "entrepots", { span: 2, section: "Stock", showIf: (r) => r.type !== "service" }),
      text("location", "Emplacement", { span: 2, section: "Stock", showIf: (r) => r.type !== "service", placeholder: "Allée, étagère…" }),
      rel("fournisseur", "Fournisseur principal", "fournisseurs", { span: 3, section: "Stock" }),
      text("barcode", "Code-barres (EAN)", { span: 3, section: "Stock" }),
      bool("pos", "Vendu en caisse", { section: "Stock", default: false }),
      bool("active", "Actif", { section: "Stock", default: true }),
      area("description", "Description", { section: "Description" }),
      computed("stock", "Stock", "number", (r, db) => (r.type === "service" ? null : stockOf(db, r.id))),
      computed("stockValue", "Valeur stock", "money", (r, db) =>
        r.type === "service" ? null : round2(stockOf(db, r.id) * (Number(r.purchasePrice) || 0)),
      ),
      computed("margin", "Marge", "percent", (r) =>
        Number(r.salePrice) > 0 ? round2(((Number(r.salePrice) - (Number(r.purchasePrice) || 0)) / Number(r.salePrice)) * 100) : null,
      ),
    ],
    columns: ["ref", "name", "category", "type", "salePrice", "margin", "stock", "stockValue"],
    title: (r) => r.name || "Article",
    subtitle: (r, db) => [r.ref, name(db, "categories", r.category)].filter(Boolean).join(" · "),
    facets: ["category", "type", "fournisseur", "entrepot"],
    defaultSort: { key: "name", dir: "asc" },
    related: [{ collection: "mouvements", field: "article", label: "Mouvements de stock" }],
    afterCreate: (r, ctx, raw) => {
      const q = Number(raw.initialStock) || 0;
      if (q) ctx.db.create("mouvements", { date: todayISO(), article: r.id, qty: q, kind: "inventaire", reference: "Stock initial" });
    },
    actions: [
      { key: "adjust", label: "Ajuster le stock", icon: "scale", primary: true, when: (r) => r.type !== "service", run: (r, c) => adjustStock(c, r) },
      {
        key: "reorder",
        label: "Commander au fournisseur",
        icon: "clipboard-list",
        when: (r) => r.type !== "service" && r.type !== "fabrique",
        run: (r, c) => c.navigate(`/achats/nouveau?fournisseur=${r.fournisseur || ""}&article=${r.id}`),
      },
      {
        key: "produce",
        label: "Lancer une fabrication",
        icon: "flask-conical",
        when: (r) => r.type === "fabrique",
        run: (r, c) => {
          const bom = c.db.list("nomenclatures").find((b) => b.product === r.id);
          c.navigate(`/fabrications/nouveau?product=${r.id}${bom ? `&nomenclature=${bom.id}` : ""}`);
        },
      },
    ],
  },
  {
    key: "mouvements",
    label: "Mouvements de stock",
    singular: "mouvement",
    line: "stock",
    icon: "arrow-left-right",
    description: "Journal de toutes les entrées et sorties : réceptions, ventes, production, inventaires.",
    keywords: ["mouvement", "mouvements de stock", "entree", "sortie", "historique stock", "tracabilite"],
    facets: ["kind"],
    fields: [
      date("date", "Date", { default: today }),
      rel("article", "Article", "articles", { required: true, span: 4 }),
      number("qty", "Quantité (+ entrée / − sortie)", { required: true, span: 2 }),
      select("kind", "Type", [
        S("entree", "Entrée", "success"),
        S("sortie", "Sortie", "warning"),
        S("vente", "Vente caisse", "warning"),
        S("production", "Production", "success"),
        S("consommation", "Consommation", "accent"),
        S("inventaire", "Inventaire", "info"),
        S("ajustement", "Ajustement", "muted"),
      ], { default: "ajustement" }),
      text("reference", "Référence", { span: 2 }),
      text("note", "Note", { span: 6 }),
    ],
    columns: ["date", "article", "qty", "kind", "reference"],
    title: (r, db) => `${name(db, "articles", r.article)} ${Number(r.qty) > 0 ? "+" : ""}${r.qty}`,
    subtitle: (r) => r.reference || "",
    dateField: "date",
    defaultSort: { key: "date", dir: "desc" },
  },

  // ═════════════ FABRICATION ═════════════
  {
    key: "nomenclatures",
    label: "Nomenclatures",
    singular: "nomenclature",
    feminine: true,
    line: "fabrication",
    icon: "list-tree",
    description: "Recettes de fabrication : composants, quantités, temps et coût de revient.",
    keywords: ["nomenclature", "bom", "recette", "composants", "fiche technique", "cout de revient", "gamme"],
    fields: [
      text("name", "Nom de la nomenclature", { required: true, span: 3 }),
      rel("product", "Produit fini", "articles", { span: 3, relationFilter: (a) => a.type === "fabrique" }),
      number("quantity", "Quantité produite", { default: 1 }),
      number("laborMinutes", "Main d'œuvre (min)", { default: 0 }),
      moneyF("hourlyCost", "Coût horaire MO", { default: 35 }),
      { key: "components", label: "Composants", type: "components", span: 6, section: "Composants", default: () => [] },
      area("notes", "Mode opératoire", { section: "Mode opératoire" }),
      computed("cost", "Coût de revient unitaire", "money", (r, db) => {
        const mat = ((r.components || []) as { articleId?: string; qty: number }[]).reduce((s, c) => {
          const a = db.get("articles", c.articleId);
          return s + (Number(c.qty) || 0) * (Number(a?.purchasePrice) || 0);
        }, 0);
        const labor = ((Number(r.laborMinutes) || 0) / 60) * (Number(r.hourlyCost) || 0);
        return round2((mat + labor) / (Number(r.quantity) || 1));
      }),
    ],
    columns: ["name", "product", "quantity", "cost"],
    title: (r) => r.name || "Nomenclature",
    subtitle: (r, db) => name(db, "articles", r.product),
    actions: [
      {
        key: "launch",
        label: "Lancer une fabrication",
        icon: "flask-conical",
        primary: true,
        run: (r, c) => c.navigate(`/fabrications/nouveau?nomenclature=${r.id}&product=${r.product || ""}`),
      },
    ],
  },
  {
    key: "fabrications",
    label: "Ordres de fabrication",
    singular: "ordre de fabrication",
    line: "fabrication",
    icon: "flask-conical",
    description: "Planifiez et suivez la production : consommation des composants et entrée des produits finis.",
    keywords: ["fabrication", "production", "ordre de fabrication", "of", "atelier", "produire", "torrefaction", "lot"],
    facets: ["product"],
    numbering: { prefix: "OF" },
    fields: [
      text("number", "Numéro", { readonly: true, span: 2, placeholder: "Automatique" }),
      rel("nomenclature", "Nomenclature", "nomenclatures", { required: true, span: 2 }),
      rel("product", "Produit", "articles", { span: 2, relationFilter: (a) => a.type === "fabrique" }),
      number("qty", "Quantité à produire", { required: true, default: 10 }),
      date("plannedDate", "Date prévue", { default: () => addDays(today(), 2) }),
      select(
        "status",
        "Statut",
        [S("brouillon", "Brouillon", "muted"), S("confirme", "Planifié", "info"), S("en_cours", "En cours", "accent"), S("termine", "Terminé", "success"), S("annule", "Annulé", "danger")],
        { default: "confirme" },
      ),
      rel("responsible", "Responsable", "employes", { span: 2 }),
      area("notes", "Notes de production"),
    ],
    columns: ["number", "product", "qty", "plannedDate", "responsible", "status"],
    title: (r) => r.number || "Ordre de fabrication",
    subtitle: (r, db) => name(db, "articles", r.product),
    statusField: "status",
    kanban: true,
    dateField: "plannedDate",
    defaultSort: { key: "plannedDate", dir: "desc" },
    beforeSave: (data, db) => {
      if (!data.product && data.nomenclature) {
        const b = db.get("nomenclatures", data.nomenclature as string);
        if (b) return { ...data, product: b.product };
      }
      return data;
    },
    actions: [
      {
        key: "start",
        label: "Démarrer",
        icon: "play",
        primary: true,
        when: (r) => r.status === "confirme" || r.status === "brouillon",
        run: (r, c) => {
          c.db.update("fabrications", r.id, { status: "en_cours" });
          c.toast("Production démarrée", "success");
        },
      },
      {
        key: "finish",
        label: "Terminer & mettre en stock",
        icon: "package-check",
        primary: true,
        when: (r) => r.status === "en_cours" || r.status === "confirme",
        run: (r, c) => finishManufacturing(c, r),
      },
    ],
  },
  {
    key: "equipements",
    label: "Équipements",
    singular: "équipement",
    line: "fabrication",
    icon: "wrench",
    description: "Parc machines, véhicules et matériel : maintenance préventive et pannes.",
    keywords: ["equipement", "machine", "maintenance", "materiel", "parc", "vehicule", "panne", "entretien", "outil"],
    facets: ["kind"],
    fields: [
      text("name", "Nom", { required: true, span: 3 }),
      select("category", "Catégorie", [S("production", "Production"), S("vehicule", "Véhicule"), S("informatique", "Informatique"), S("boutique", "Boutique"), S("autre", "Autre")]),
      select(
        "status",
        "État",
        [S("operationnel", "Opérationnel", "success"), S("maintenance", "En maintenance", "warning"), S("panne", "En panne", "danger"), S("hors_service", "Hors service", "muted")],
        { default: "operationnel" },
      ),
      text("serial", "N° de série", { span: 2 }),
      text("location", "Emplacement", { span: 2 }),
      date("purchaseDate", "Date d'achat"),
      moneyF("purchaseValue", "Valeur d'achat"),
      date("lastMaintenance", "Dernière maintenance", { section: "Maintenance" }),
      number("intervalDays", "Périodicité (jours)", { default: 180, section: "Maintenance" }),
      date("nextMaintenance", "Prochaine maintenance", { section: "Maintenance", readonly: true }),
      area("notes", "Historique / remarques", { section: "Maintenance" }),
    ],
    columns: ["name", "category", "location", "nextMaintenance", "status"],
    title: (r) => r.name || "Équipement",
    subtitle: (r) => [r.serial, r.location].filter(Boolean).join(" · "),
    statusField: "status",
    beforeSave: (data) =>
      data.lastMaintenance ? { ...data, nextMaintenance: addDays(String(data.lastMaintenance), Number(data.intervalDays) || 180) } : data,
    actions: [
      {
        key: "done",
        label: "Maintenance effectuée",
        icon: "check-circle",
        primary: true,
        run: (r, c) => {
          c.db.update("equipements", r.id, {
            lastMaintenance: todayISO(),
            nextMaintenance: addDays(todayISO(), Number(r.intervalDays) || 180),
            status: "operationnel",
          });
          c.toast("Maintenance enregistrée, prochaine échéance planifiée", "success");
        },
      },
      {
        key: "breakdown",
        label: "Déclarer une panne",
        icon: "alert-triangle",
        danger: true,
        when: (r) => r.status !== "panne",
        run: (r, c) => {
          c.db.update("equipements", r.id, { status: "panne" });
          c.toast("Panne déclarée", "warning");
        },
      },
    ],
  },

  // ═════════════ FINANCE ═════════════
  {
    key: "paiements",
    label: "Paiements",
    singular: "paiement",
    line: "finance",
    icon: "banknote",
    description: "Tous les flux de trésorerie : encaissements clients, règlements fournisseurs, charges.",
    keywords: ["paiement", "reglement", "encaissement", "decaissement", "virement", "transaction", "flux", "banque", "operation bancaire"],
    facets: ["category", "method", "account"],
    fields: [
      date("date", "Date", { default: today }),
      select("direction", "Sens", [S("entree", "Encaissement", "success"), S("sortie", "Décaissement", "danger")], { default: "entree" }),
      moneyF("amount", "Montant", { required: true }),
      text("label", "Libellé", { span: 4 }),
      select("category", "Catégorie", CASH_CATEGORIES, { default: "vente" }),
      select("method", "Mode", PAYMENT_METHODS, { default: "virement" }),
      rel("account", "Compte", "comptes", { span: 2 }),
      rel("client", "Client", "clients", { span: 3, showIf: (r) => r.direction !== "sortie" }),
      rel("facture", "Facture réglée", "factures", { span: 3, showIf: (r) => r.direction !== "sortie" }),
      rel("fournisseur", "Fournisseur", "fournisseurs", { span: 3, showIf: (r) => r.direction === "sortie" }),
      rel("factureFournisseur", "Facture fournisseur", "factures-fournisseurs", { span: 3, showIf: (r) => r.direction === "sortie" }),
      rel("noteFrais", "Note de frais", "notes-de-frais", { span: 3, showIf: (r) => r.category === "note_frais" }),
      text("reference", "Référence bancaire", { span: 3 }),
    ],
    columns: ["date", "label", "category", "account", "direction", "amount"],
    title: (r) => r.label || (r.direction === "entree" ? "Encaissement" : "Décaissement"),
    subtitle: (r, db) => name(db, "comptes", r.account),
    amountField: "amount",
    dateField: "date",
    defaultSort: { key: "date", dir: "desc" },
  },
  {
    key: "comptes",
    label: "Comptes bancaires",
    singular: "compte",
    line: "finance",
    icon: "landmark",
    description: "Banques et caisses : soldes calculés en temps réel.",
    keywords: ["compte bancaire", "banque", "caisse", "solde", "iban", "rib"],
    fields: [
      text("name", "Nom du compte", { required: true, span: 3 }),
      select("kind", "Type", [S("banque", "Compte courant"), S("caisse", "Caisse espèces"), S("epargne", "Épargne")], { default: "banque" }),
      text("bank", "Banque", { span: 2 }),
      text("iban", "IBAN", { span: 4 }),
      text("bic", "BIC", { span: 2 }),
      moneyF("opening", "Solde d'ouverture"),
      date("openingDate", "Au", { default: today }),
      computed("balance", "Solde actuel", "money", (r, db) =>
        round2(
          (Number(r.opening) || 0) +
            db
              .list("paiements")
              .filter((p) => p.account === r.id)
              .reduce((s, p) => s + (p.direction === "sortie" ? -1 : 1) * (Number(p.amount) || 0), 0),
        ),
      ),
    ],
    columns: ["name", "kind", "bank", "balance"],
    title: (r) => r.name || "Compte",
    subtitle: (r) => r.bank || "",
    related: [{ collection: "paiements", field: "account", label: "Opérations" }],
  },
  {
    key: "notes-de-frais",
    label: "Notes de frais",
    singular: "note de frais",
    feminine: true,
    line: "finance",
    icon: "wallet",
    description: "Dépenses engagées par l'équipe : justificatifs, validation et remboursement.",
    keywords: ["note de frais", "notes de frais", "frais", "depense", "remboursement", "ticket restaurant", "deplacement", "justificatif"],
    facets: ["category", "employe"],
    numbering: { prefix: "NDF" },
    fields: [
      text("number", "Numéro", { readonly: true, span: 2, placeholder: "Automatique" }),
      rel("employe", "Salarié", "employes", { required: true, span: 2 }),
      date("date", "Date de la dépense", { default: today }),
      text("label", "Description", { required: true, span: 4 }),
      select("category", "Catégorie", [
        S("repas", "Repas"),
        S("transport", "Transport"),
        S("hebergement", "Hébergement"),
        S("carburant", "Carburant"),
        S("fournitures", "Fournitures"),
        S("autre", "Autre"),
      ], { default: "repas" }),
      moneyF("amountTTC", "Montant TTC", { required: true }),
      moneyF("vat", "Dont TVA"),
      select(
        "status",
        "Statut",
        [
          S("brouillon", "Brouillon", "muted"),
          S("soumise", "Soumise", "info"),
          S("approuvee", "Approuvée", "accent"),
          S("remboursee", "Remboursée", "success"),
          S("refusee", "Refusée", "danger"),
        ],
        { default: "soumise" },
      ),
      area("notes", "Commentaire"),
    ],
    columns: ["number", "employe", "date", "label", "amountTTC", "status"],
    title: (r) => r.label || r.number || "Note de frais",
    subtitle: (r, db) => name(db, "employes", r.employe),
    statusField: "status",
    amountField: "amountTTC",
    dateField: "date",
    defaultSort: { key: "date", dir: "desc" },
    kanban: true,
    actions: [
      {
        key: "approve",
        label: "Approuver",
        icon: "check-circle",
        primary: true,
        when: (r) => r.status === "soumise" || r.status === "brouillon",
        run: (r, c) => {
          c.db.update("notes-de-frais", r.id, { status: "approuvee" });
          c.toast("Note de frais approuvée", "success");
        },
      },
      {
        key: "refund",
        label: "Rembourser",
        icon: "banknote",
        primary: true,
        when: (r) => r.status === "approuvee",
        run: (r, c) => {
          const acc = c.db.list("comptes").find((a) => a.kind === "banque");
          const emp = c.db.get("employes", r.employe);
          c.db.create("paiements", {
            date: todayISO(),
            direction: "sortie",
            amount: Number(r.amountTTC) || 0,
            label: `Remboursement ${r.number} — ${emp ? emp.firstName + " " + emp.lastName : ""}`,
            category: "note_frais",
            method: "virement",
            account: acc?.id,
            noteFrais: r.id,
          });
          c.db.update("notes-de-frais", r.id, { status: "remboursee" });
          c.toast("Remboursement enregistré", "success");
        },
      },
      {
        key: "refuse",
        label: "Refuser",
        icon: "x-circle",
        danger: true,
        when: (r) => r.status === "soumise",
        run: (r, c) => {
          c.db.update("notes-de-frais", r.id, { status: "refusee" });
          c.toast("Note de frais refusée", "info");
        },
      },
    ],
  },

  // ═════════════ ÉQUIPE ═════════════
  {
    key: "employes",
    label: "Salariés",
    singular: "salarié",
    line: "equipe",
    icon: "id-card",
    description: "Dossiers du personnel : contrats, postes, rémunérations, soldes de congés.",
    keywords: ["salarie", "employe", "personnel", "equipe", "collaborateur", "rh", "ressources humaines", "staff", "contrat", "organigramme"],
    facets: ["department", "contract"],
    fields: [
      text("firstName", "Prénom", { required: true, span: 2, section: "Identité" }),
      text("lastName", "Nom", { required: true, span: 2, section: "Identité" }),
      text("jobTitle", "Poste", { span: 2, section: "Identité" }),
      select(
        "department",
        "Service",
        [S("Direction", "Direction"), S("Production", "Production"), S("Commercial", "Commercial"), S("Boutique", "Boutique"), S("Administration", "Administration"), S("Logistique", "Logistique")],
        { section: "Identité" },
      ),
      rel("manager", "Responsable", "employes", { span: 2, section: "Identité" }),
      select(
        "status",
        "Statut",
        [S("actif", "Actif", "success"), S("essai", "Période d'essai", "info"), S("absent", "Absent", "warning"), S("sorti", "Sorti", "muted")],
        { default: "actif", section: "Identité" },
      ),
      email("email", "E-mail pro", { section: "Coordonnées" }),
      phone("phone", "Téléphone", { section: "Coordonnées" }),
      text("address", "Adresse", { span: 6, section: "Coordonnées" }),
      select("contract", "Contrat", [S("CDI", "CDI"), S("CDD", "CDD"), S("alternance", "Alternance"), S("stage", "Stage"), S("interim", "Intérim"), S("freelance", "Freelance")], {
        default: "CDI",
        section: "Contrat",
      }),
      date("hireDate", "Date d'entrée", { section: "Contrat", default: today }),
      date("endDate", "Fin de contrat", { section: "Contrat", showIf: (r) => r.contract !== "CDI" }),
      moneyF("salary", "Salaire brut mensuel", { section: "Contrat" }),
      number("weeklyHours", "Heures / semaine", { section: "Contrat", default: 35 }),
      number("leaveBalance", "Solde congés (j)", { section: "Contrat", default: 25 }),
      area("notes", "Notes RH", { section: "Notes" }),
    ],
    columns: ["lastName", "firstName", "jobTitle", "department", "contract", "status"],
    title: (r) => `${r.firstName ?? ""} ${r.lastName ?? ""}`.trim() || "Salarié",
    subtitle: (r) => [r.jobTitle, r.department].filter(Boolean).join(" · "),
    statusField: "status",
    defaultSort: { key: "lastName", dir: "asc" },
    related: [
      { collection: "conges", field: "employe", label: "Congés & absences" },
      { collection: "notes-de-frais", field: "employe", label: "Notes de frais" },
      { collection: "taches", field: "assignee", label: "Tâches" },
      { collection: "temps", field: "employe", label: "Temps saisis" },
    ],
    actions: [
      { key: "leave", label: "Poser un congé", icon: "palmtree", primary: true, run: (r, c) => c.navigate(`/conges/nouveau?employe=${r.id}`) },
      { key: "expense", label: "Note de frais", icon: "wallet", run: (r, c) => c.navigate(`/notes-de-frais/nouveau?employe=${r.id}`) },
    ],
  },
  {
    key: "conges",
    label: "Congés & absences",
    singular: "absence",
    feminine: true,
    line: "equipe",
    icon: "palmtree",
    description: "Demandes de congés, RTT, arrêts : validation et décompte automatique des jours.",
    keywords: ["conge", "conges", "absence", "vacances", "rtt", "maladie", "arret", "cp", "planning absences"],
    facets: ["kind", "employe"],
    fields: [
      rel("employe", "Salarié", "employes", { required: true, span: 3 }),
      select("type", "Type", [
        S("cp", "Congés payés"),
        S("rtt", "RTT"),
        S("maladie", "Maladie"),
        S("sans_solde", "Sans solde"),
        S("formation", "Formation"),
        S("parental", "Parental"),
      ], { default: "cp", span: 3 }),
      date("start", "Du", { required: true, default: today }),
      date("end", "Au (inclus)", { required: true, default: today }),
      number("days", "Jours ouvrés", { readonly: true }),
      select("status", "Statut", [S("demande", "Demandé", "warning"), S("approuve", "Approuvé", "success"), S("refuse", "Refusé", "danger")], { default: "demande" }),
      area("comment", "Commentaire"),
    ],
    columns: ["employe", "type", "start", "end", "days", "status"],
    title: (r, db) => `${name(db, "employes", r.employe)} — ${r.days ?? ""} j`,
    subtitle: (r) => `${r.start ?? ""} → ${r.end ?? ""}`,
    statusField: "status",
    dateField: "start",
    defaultSort: { key: "start", dir: "desc" },
    kanban: true,
    beforeSave: (data) => ({ ...data, days: businessDays(String(data.start || ""), String(data.end || "")) }),
    actions: [
      {
        key: "approve",
        label: "Approuver",
        icon: "check-circle",
        primary: true,
        when: (r) => r.status === "demande",
        run: (r, c) => {
          c.db.update("conges", r.id, { status: "approuve" });
          if (r.type === "cp") {
            const e = c.db.get("employes", r.employe);
            if (e) c.db.update("employes", e.id, { leaveBalance: round2((Number(e.leaveBalance) || 0) - (Number(r.days) || 0)) });
          }
          c.toast("Absence approuvée", "success");
        },
      },
      {
        key: "refuse",
        label: "Refuser",
        icon: "x-circle",
        danger: true,
        when: (r) => r.status === "demande",
        run: (r, c) => {
          c.db.update("conges", r.id, { status: "refuse" });
          c.toast("Demande refusée", "info");
        },
      },
    ],
  },
  {
    key: "candidats",
    label: "Recrutement",
    singular: "candidat",
    line: "equipe",
    icon: "user-plus",
    description: "Pipeline de recrutement : candidatures, entretiens, offres et embauches.",
    keywords: ["recrutement", "candidat", "candidature", "embauche", "entretien", "cv", "offre d emploi", "recruter"],
    facets: ["position"],
    fields: [
      text("name", "Nom complet", { required: true, span: 3 }),
      text("position", "Poste visé", { span: 3 }),
      email("email"),
      phone("phone"),
      select(
        "stage",
        "Étape",
        [
          S("nouveau", "Nouveau", "info"),
          S("preselection", "Présélection", "info"),
          S("entretien", "Entretien", "accent"),
          S("offre", "Offre", "warning"),
          S("embauche", "Embauché", "success"),
          S("refuse", "Refusé", "muted"),
        ],
        { default: "nouveau" },
      ),
      select("source", "Source", [S("site", "Site carrière"), S("jobboard", "Job board"), S("cooptation", "Cooptation"), S("linkedin", "Réseau pro"), S("spontanee", "Spontanée")]),
      { key: "rating", label: "Évaluation", type: "rating", span: 2 },
      moneyF("expectedSalary", "Prétentions (brut annuel)"),
      date("availability", "Disponible le"),
      area("notes", "Compte-rendu"),
    ],
    columns: ["name", "position", "source", "rating", "stage"],
    title: (r) => r.name || "Candidat",
    subtitle: (r) => r.position || "",
    statusField: "stage",
    kanban: true,
    actions: [
      {
        key: "interview",
        label: "Planifier un entretien",
        icon: "calendar-plus",
        when: (r) => ["nouveau", "preselection"].includes(r.stage),
        run: (r, c) => {
          c.db.update("candidats", r.id, { stage: "entretien" });
          c.db.create("evenements", { title: `Entretien — ${r.name}`, date: addDays(todayISO(), 3), time: "10:00", kind: "reunion", notes: r.position || "" });
          c.toast("Entretien ajouté à l'agenda (J+3, 10:00)", "success");
        },
      },
      { key: "hire", label: "Embaucher", icon: "badge-check", primary: true, when: (r) => r.stage !== "embauche" && r.stage !== "refuse", run: (r, c) => hireCandidate(c, r) },
    ],
  },

  // ═════════════ PROJETS & SAV ═════════════
  {
    key: "projets",
    label: "Projets",
    singular: "projet",
    line: "projets",
    icon: "folder-kanban",
    description: "Projets internes et clients : budget, avancement, temps passé, facturation au temps.",
    keywords: ["projet", "projets", "chantier", "mission", "dossier", "gestion de projet", "avancement"],
    facets: ["client"],
    fields: [
      text("name", "Nom du projet", { required: true, span: 4 }),
      select("status", "Statut", [S("a_demarrer", "À démarrer", "muted"), S("en_cours", "En cours", "info"), S("en_pause", "En pause", "warning"), S("termine", "Terminé", "success")], {
        default: "a_demarrer",
      }),
      rel("client", "Client", "clients", { span: 3 }),
      rel("manager", "Chef de projet", "employes", { span: 3 }),
      date("start", "Début", { default: today }),
      date("end", "Fin prévue", { default: () => addDays(today(), 60) }),
      moneyF("budget", "Budget HT"),
      select("billing", "Facturation", [S("forfait", "Au forfait"), S("regie", "Au temps passé"), S("interne", "Interne")], { default: "forfait" }),
      moneyF("hourlyRate", "Taux horaire HT", { showIf: (r) => r.billing === "regie", default: 65 }),
      area("description", "Description"),
      computed("progress", "Avancement", "percent", (r, db) => {
        const t = db.list("taches").filter((x) => x.projet === r.id);
        if (!t.length) return 0;
        return Math.round((t.filter((x) => x.status === "termine").length / t.length) * 100);
      }),
      computed("hours", "Heures passées", "hours", (r, db) =>
        round2(
          db
            .list("temps")
            .filter((x) => x.projet === r.id)
            .reduce((s, x) => s + (Number(x.hours) || 0), 0),
        ),
      ),
    ],
    columns: ["name", "client", "manager", "end", "progress", "hours", "status"],
    title: (r) => r.name || "Projet",
    subtitle: (r, db) => name(db, "clients", r.client) || "Projet interne",
    statusField: "status",
    kanban: true,
    related: [
      { collection: "taches", field: "projet", label: "Tâches" },
      { collection: "temps", field: "projet", label: "Temps passé" },
    ],
    actions: [
      { key: "task", label: "Ajouter une tâche", icon: "list-plus", primary: true, run: (r, c) => c.navigate(`/taches/nouveau?projet=${r.id}`) },
      { key: "time", label: "Saisir du temps", icon: "timer", run: (r, c) => c.navigate(`/temps/nouveau?projet=${r.id}`) },
      { key: "bill", label: "Facturer le temps passé", icon: "receipt", when: (r) => r.billing === "regie", run: (r, c) => billProjectTime(c, r) },
    ],
  },
  {
    key: "taches",
    label: "Tâches",
    singular: "tâche",
    feminine: true,
    line: "projets",
    icon: "square-check",
    description: "Le tableau de bord de l'équipe : à faire, en cours, terminé.",
    keywords: ["tache", "taches", "todo", "a faire", "kanban", "action", "checklist"],
    facets: ["priority", "projet"],
    fields: [
      text("title", "Tâche", { required: true, span: 4 }),
      rel("projet", "Projet", "projets", { span: 2 }),
      rel("assignee", "Assignée à", "employes", { span: 2 }),
      date("due", "Échéance"),
      select("priority", "Priorité", PRIORITY, { default: "normale" }),
      select(
        "status",
        "Statut",
        [S("a_faire", "À faire", "muted"), S("en_cours", "En cours", "info"), S("en_revue", "En revue", "warning"), S("termine", "Terminé", "success")],
        { default: "a_faire" },
      ),
      { key: "estimate", label: "Estimation", type: "hours", span: 2 },
      area("description", "Détails"),
    ],
    columns: ["title", "projet", "assignee", "due", "priority", "status"],
    title: (r) => r.title || "Tâche",
    subtitle: (r, db) => name(db, "projets", r.projet),
    statusField: "status",
    kanban: true,
    dateField: "due",
    actions: [
      {
        key: "done",
        label: "Marquer terminée",
        icon: "check-circle",
        primary: true,
        when: (r) => r.status !== "termine",
        run: (r, c) => {
          c.db.update("taches", r.id, { status: "termine" });
          c.toast("Tâche terminée ✓", "success");
        },
      },
    ],
  },
  {
    key: "temps",
    label: "Feuilles de temps",
    singular: "saisie de temps",
    feminine: true,
    line: "projets",
    icon: "timer",
    description: "Temps passé par projet et par personne, facturable ou non.",
    keywords: ["temps", "feuille de temps", "timesheet", "heures", "pointage", "temps passe", "imputation"],
    facets: ["employe", "projet"],
    fields: [
      date("date", "Date", { default: today }),
      rel("employe", "Salarié", "employes", { required: true, span: 2 }),
      rel("projet", "Projet", "projets", { required: true, span: 2 }),
      { key: "hours", label: "Durée", type: "hours", span: 2, required: true, default: 1 },
      text("description", "Travail réalisé", { span: 4 }),
      bool("billable", "Facturable", { default: true }),
      bool("billed", "Déjà facturé", { readonly: true }),
    ],
    columns: ["date", "employe", "projet", "hours", "description", "billable"],
    title: (r, db) => `${name(db, "employes", r.employe)} · ${r.hours ?? 0} h`,
    subtitle: (r, db) => name(db, "projets", r.projet),
    dateField: "date",
    defaultSort: { key: "date", dir: "desc" },
  },
  {
    key: "sav",
    label: "Tickets SAV",
    singular: "ticket",
    line: "projets",
    icon: "life-buoy",
    description: "Service après-vente et support client : demandes, priorités, résolutions.",
    keywords: ["sav", "support", "ticket", "reclamation", "panne client", "service apres vente", "assistance", "helpdesk", "incident"],
    facets: ["priority", "channel"],
    numbering: { prefix: "SAV" },
    fields: [
      text("number", "Numéro", { readonly: true, span: 2, placeholder: "Automatique" }),
      text("subject", "Objet", { required: true, span: 4 }),
      rel("client", "Client", "clients", { span: 2 }),
      rel("article", "Produit concerné", "articles", { span: 2 }),
      select("channel", "Canal", [S("telephone", "Téléphone"), S("email", "E-mail"), S("site", "Site web"), S("boutique", "Boutique")]),
      select("priority", "Priorité", PRIORITY, { default: "normale" }),
      select(
        "status",
        "Statut",
        [S("nouveau", "Nouveau", "info"), S("en_cours", "En cours", "accent"), S("attente", "En attente client", "warning"), S("resolu", "Résolu", "success"), S("ferme", "Fermé", "muted")],
        { default: "nouveau" },
      ),
      rel("assignee", "Technicien", "employes", { span: 2 }),
      date("openedAt", "Ouvert le", { default: today }),
      area("description", "Description du problème"),
      area("resolution", "Résolution"),
    ],
    columns: ["number", "subject", "client", "priority", "openedAt", "status"],
    title: (r) => r.subject || r.number || "Ticket",
    subtitle: (r, db) => [r.number, name(db, "clients", r.client)].filter(Boolean).join(" · "),
    statusField: "status",
    kanban: true,
    dateField: "openedAt",
    defaultSort: { key: "openedAt", dir: "desc" },
    actions: [
      {
        key: "take",
        label: "Prendre en charge",
        icon: "hand",
        primary: true,
        when: (r) => r.status === "nouveau",
        run: (r, c) => {
          c.db.update("sav", r.id, { status: "en_cours" });
          c.toast("Ticket pris en charge", "success");
        },
      },
      {
        key: "resolve",
        label: "Résoudre",
        icon: "check-circle",
        primary: true,
        when: (r) => ["en_cours", "attente", "nouveau"].includes(r.status),
        run: async (r, c) => {
          const v = await c.prompt({
            title: "Résolution du ticket",
            fields: [{ key: "resolution", label: "Qu'avez-vous fait ?", type: "textarea", span: 6 }],
            values: { resolution: r.resolution || "" },
            submitLabel: "Marquer résolu",
          });
          if (!v) return;
          c.db.update("sav", r.id, { status: "resolu", resolution: v.resolution });
          c.toast("Ticket résolu", "success");
        },
      },
    ],
  },
  {
    key: "evenements",
    label: "Rendez-vous",
    singular: "rendez-vous",
    line: "projets",
    icon: "calendar",
    description: "Rendez-vous, réunions, formations et échéances de l'entreprise.",
    keywords: ["rendez-vous", "rdv", "evenement", "reunion", "agenda", "calendrier", "planning", "meeting"],
    facets: ["kind"],
    fields: [
      text("title", "Titre", { required: true, span: 4 }),
      select("kind", "Type", [
        S("rdv", "RDV client", "info"),
        S("reunion", "Réunion", "accent"),
        S("livraison", "Livraison", "warning"),
        S("formation", "Formation", "success"),
        S("echeance", "Échéance", "danger"),
        S("autre", "Autre", "muted"),
      ], { default: "rdv" }),
      date("date", "Date", { required: true, default: today }),
      { key: "time", label: "Heure", type: "time", span: 2, default: "09:00" },
      number("duration", "Durée (min)", { default: 60 }),
      rel("client", "Client", "clients", { span: 3 }),
      text("location", "Lieu", { span: 3 }),
      area("notes", "Notes"),
    ],
    columns: ["date", "time", "title", "kind", "client", "location"],
    title: (r) => r.title || "Rendez-vous",
    subtitle: (r) => `${r.date ?? ""} ${r.time ?? ""}`,
    dateField: "date",
    defaultSort: { key: "date", dir: "asc" },
  },

  // ═════════════ BUREAU ═════════════
  {
    key: "documents",
    label: "Documents",
    singular: "document",
    line: "bureau",
    icon: "folder-open",
    description: "La bibliothèque : tous les fichiers déposés, lus et classés par l'IA.",
    keywords: ["document", "documents", "fichier", "ged", "archive", "pdf", "scan", "justificatif", "contrat", "piece jointe"],
    facets: ["kind"],
    noCreate: true,
    fields: [
      text("name", "Nom du fichier", { required: true, span: 4 }),
      select("kind", "Type", [
        S("facture_fournisseur", "Facture fournisseur"),
        S("facture_client", "Facture client"),
        S("devis", "Devis"),
        S("bon_commande", "Bon de commande"),
        S("bon_livraison", "Bon de livraison"),
        S("contrat", "Contrat"),
        S("justificatif", "Justificatif"),
        S("cv", "CV"),
        S("tableau", "Tableau / export"),
        S("autre", "Autre"),
      ], { default: "autre" }),
      date("date", "Date", { default: today }),
      text("mime", "Format", { span: 2, readonly: true }),
      number("size", "Taille (octets)", { readonly: true }),
      { key: "tags", label: "Étiquettes", type: "tags", span: 6 },
      area("summary", "Résumé IA"),
    ],
    columns: ["name", "kind", "date", "size"],
    title: (r) => r.name || "Document",
    subtitle: (r) => r.summary || "",
    dateField: "date",
    defaultSort: { key: "date", dir: "desc" },
  },
  // ═════════════ NOUVEAUX MODULES ═════════════
  {
    key: "contacts",
    label: "Contacts",
    singular: "contact",
    line: "ventes",
    icon: "contact",
    description: "Les interlocuteurs de vos clients et fournisseurs, avec leur consentement RGPD.",
    keywords: ["contact", "contacts", "interlocuteur", "annuaire", "carnet d adresses", "personne", "decideur", "rgpd", "consentement"],
    fields: [
      text("firstName", "Prénom", { span: 2, section: "Identité" }),
      text("lastName", "Nom", { required: true, span: 2, section: "Identité" }),
      text("role", "Fonction", { span: 2, section: "Identité" }),
      rel("client", "Client", "clients", { span: 3, section: "Identité" }),
      rel("fournisseur", "Fournisseur", "fournisseurs", { span: 3, section: "Identité" }),
      email("email", "E-mail", { section: "Coordonnées" }),
      phone("phone", "Téléphone", { section: "Coordonnées" }),
      phone("mobile", "Mobile", { section: "Coordonnées" }),
      bool("decision", "Décideur", { section: "Coordonnées", default: false }),
      bool("consent", "Accepte la prospection", { section: "RGPD", default: false, help: "Consentement à recevoir des offres commerciales (obligatoire pour les particuliers)." }),
      date("consentDate", "Date du consentement", { section: "RGPD", showIf: (r) => !!r.consent }),
      select("source", "Origine du contact", [S("salon", "Salon"), S("site", "Site web"), S("recommandation", "Recommandation"), S("client", "Client existant"), S("autre", "Autre")], { section: "RGPD" }),
      area("notes", "Notes", { section: "Notes" }),
      computed("fullName", "Nom complet", "text", (r) => `${r.firstName ?? ""} ${r.lastName ?? ""}`.trim()),
      computed("company", "Société", "text", (r, db) => name(db, "clients", r.client) || name(db, "fournisseurs", r.fournisseur)),
    ],
    columns: ["fullName", "company", "role", "email", "phone", "consent"],
    title: (r) => `${r.firstName ?? ""} ${r.lastName ?? ""}`.trim() || "Contact",
    subtitle: (r, db) => [r.role, name(db, "clients", r.client) || name(db, "fournisseurs", r.fournisseur)].filter(Boolean).join(" · "),
    defaultSort: { key: "lastName", dir: "asc" },
    facets: ["decision", "consent", "source"],
    actions: [
      { key: "mail", label: "Écrire un e-mail", icon: "mail", primary: true, when: (r) => !!r.email, run: (r) => { window.location.href = `mailto:${r.email}`; } },
      { key: "opp", label: "Nouvelle opportunité", icon: "target", when: (r) => !!r.client, run: (r, c) => c.navigate(`/opportunites/nouveau?client=${r.client}`) },
    ],
  },
  {
    key: "abonnements",
    label: "Abonnements",
    singular: "abonnement",
    line: "ventes",
    icon: "repeat",
    description: "Contrats récurrents (location, maintenance, livraisons) : la facture du mois se génère en un clic.",
    keywords: ["abonnement", "contrat", "recurrent", "location", "maintenance", "mensuel", "facturation recurrente", "mrr"],
    numbering: { prefix: "ABO" },
    document: { partner: "client", partnerField: "client", priceSource: "salePrice" },
    fields: [
      text("number", "Numéro", { readonly: true, span: 2, placeholder: "Automatique" }),
      rel("client", "Client", "clients", { required: true, span: 4 }),
      text("title", "Objet", { span: 4, placeholder: "Location machine espresso" }),
      select("frequency", "Fréquence", [S("mensuel", "Mensuelle"), S("trimestriel", "Trimestrielle"), S("annuel", "Annuelle")], { default: "mensuel" }),
      date("startDate", "Début", { default: today }),
      date("nextDate", "Prochaine facture", { default: today }),
      date("endDate", "Fin (optionnelle)"),
      select("status", "Statut", [S("actif", "Actif", "success"), S("suspendu", "Suspendu", "warning"), S("termine", "Terminé", "muted")], { default: "actif" }),
      linesField(),
      area("notes", "Conditions", { section: "Conditions" }),
      ...docTotalsFields(),
      computed("mrr", "Revenu mensuel HT", "money", (r) => {
        const ht = Number(r.totalHT) || docTotals(r.lines).ht;
        return round2(r.frequency === "annuel" ? ht / 12 : r.frequency === "trimestriel" ? ht / 3 : ht);
      }),
    ],
    columns: ["number", "client", "title", "frequency", "nextDate", "mrr", "status"],
    title: (r) => r.title || r.number || "Abonnement",
    subtitle: (r, db) => name(db, "clients", r.client),
    statusField: "status",
    amountField: "totalTTC",
    dateField: "nextDate",
    defaultSort: { key: "nextDate", dir: "asc" },
    beforeSave: docBefore,
    facets: ["frequency"],
    actions: [
      {
        key: "bill",
        label: "Générer la facture",
        icon: "receipt",
        primary: true,
        when: (r) => r.status === "actif",
        run: (r, c) => {
          const months = r.frequency === "annuel" ? 12 : r.frequency === "trimestriel" ? 3 : 1;
          const base = String(r.nextDate || today());
          const d = new Date(base + "T12:00:00");
          d.setMonth(d.getMonth() + months);
          const next = d.toISOString().slice(0, 10);
          derive(c, "abonnements", r, "factures", { date: today(), status: "brouillon", notes: `${r.title || "Abonnement"} — période du ${base.split("-").reverse().join("/")}` }, { message: "Facture de l'abonnement créée (brouillon)" });
          c.db.update("abonnements", r.id, { nextDate: next });
        },
      },
      { key: "pause", label: "Suspendre", icon: "pause", when: (r) => r.status === "actif", run: (r, c) => { c.db.update("abonnements", r.id, { status: "suspendu" }); } },
      { key: "resume", label: "Réactiver", icon: "play", when: (r) => r.status === "suspendu", run: (r, c) => { c.db.update("abonnements", r.id, { status: "actif" }); } },
    ],
  },
  {
    key: "clotures",
    label: "Clôtures de caisse",
    singular: "clôture de caisse",
    feminine: true,
    line: "ventes",
    icon: "lock",
    description: "Tickets Z journaliers : totaux scellés et grand total perpétuel (loi anti-fraude TVA).",
    keywords: ["cloture", "ticket z", "z de caisse", "fin de journee", "grand total", "nf525", "anti fraude"],
    numbering: { prefix: "Z" },
    noCreate: true,
    fields: [
      text("number", "Numéro", { readonly: true, span: 2 }),
      date("date", "Journée", { default: today }),
      number("count", "Tickets", { readonly: true }),
      moneyF("totalHT", "Total HT", { readonly: true }),
      moneyF("totalTVA", "TVA", { readonly: true }),
      moneyF("totalTTC", "Total TTC", { readonly: true }),
      moneyF("grandTotal", "Grand total perpétuel", { readonly: true }),
      text("byMethod", "Par mode de paiement", { span: 6, readonly: true }),
      text("byVat", "Par taux de TVA", { span: 6, readonly: true }),
      text("hash", "Empreinte (SHA-256)", { span: 6, readonly: true }),
    ],
    columns: ["number", "date", "count", "totalTTC", "grandTotal"],
    title: (r) => r.number || "Clôture",
    subtitle: (r) => `Journée du ${String(r.date || "").split("-").reverse().join("/")}`,
    amountField: "totalTTC",
    dateField: "date",
    defaultSort: { key: "date", dir: "desc" },
  },
  {
    key: "categories",
    label: "Catégories d'articles",
    singular: "catégorie",
    feminine: true,
    line: "stock",
    icon: "tags",
    description: "Familles et sous-familles du catalogue : elles servent de filtres rapides partout.",
    keywords: ["categorie", "categories", "famille", "sous famille", "rayon", "gamme", "classement articles"],
    fields: [
      text("name", "Nom", { required: true, span: 3 }),
      rel("parent", "Catégorie parente", "categories", { span: 3 }),
      text("code", "Code", { span: 2 }),
      select("color", "Couleur", [
        S("#2563eb", "Bleu", "info"),
        S("#7c3aed", "Violet", "accent"),
        S("#db2777", "Rose"),
        S("#f97316", "Orange", "warning"),
        S("#eab308", "Jaune"),
        S("#10b981", "Vert", "success"),
        S("#06b6d4", "Cyan"),
        S("#64748b", "Gris", "muted"),
      ], { default: "#7c3aed" }),
      area("description", "Description"),
      computed("count", "Articles", "number", (r, db) => db.list("articles").filter((a) => a.category === r.id).length),
      computed("stockValue", "Valeur du stock", "money", (r, db) =>
        round2(db.list("articles").filter((a) => a.category === r.id && a.type !== "service").reduce((s, a) => s + stockOf(db, a.id) * (Number(a.purchasePrice) || 0), 0)),
      ),
    ],
    columns: ["name", "parent", "code", "count", "stockValue"],
    title: (r) => r.name || "Catégorie",
    subtitle: (r, db) => name(db, "categories", r.parent),
    defaultSort: { key: "name", dir: "asc" },
    related: [{ collection: "articles", field: "category", label: "Articles" }],
    actions: [{ key: "add", label: "Ajouter un article", icon: "plus", primary: true, run: (r, c) => c.navigate(`/articles/nouveau?category=${r.id}`) }],
  },
  {
    key: "entrepots",
    label: "Entrepôts",
    singular: "entrepôt",
    line: "stock",
    icon: "warehouse",
    description: "Lieux de stockage : réserve, atelier, boutique, véhicule de livraison.",
    keywords: ["entrepot", "entrepots", "depot", "magasin", "reserve", "emplacement", "site", "lieu de stockage"],
    fields: [
      text("name", "Nom", { required: true, span: 3 }),
      text("code", "Code", { span: 2 }),
      select("kind", "Type", [S("entrepot", "Entrepôt"), S("boutique", "Boutique"), S("atelier", "Atelier"), S("vehicule", "Véhicule")], { default: "entrepot" }),
      ...ADDRESS_FIELDS,
      rel("manager", "Responsable", "employes", { span: 3, section: "Organisation" }),
      bool("active", "Actif", { section: "Organisation", default: true }),
      computed("count", "Articles", "number", (r, db) => db.list("articles").filter((a) => a.entrepot === r.id).length),
      computed("stockValue", "Valeur du stock", "money", (r, db) =>
        round2(db.list("articles").filter((a) => a.entrepot === r.id && a.type !== "service").reduce((s, a) => s + stockOf(db, a.id) * (Number(a.purchasePrice) || 0), 0)),
      ),
    ],
    columns: ["name", "kind", "city", "manager", "count", "stockValue"],
    title: (r) => r.name || "Entrepôt",
    subtitle: (r) => [r.code, r.city].filter(Boolean).join(" · "),
    defaultSort: { key: "name", dir: "asc" },
    related: [{ collection: "articles", field: "entrepot", label: "Articles stockés" }],
    facets: ["kind"],
  },
  {
    key: "qualite",
    label: "Qualité",
    singular: "non-conformité",
    feminine: true,
    line: "fabrication",
    icon: "shield-alert",
    description: "Non-conformités (réception, production, client) et actions correctives.",
    keywords: ["qualite", "non conformite", "nc", "defaut", "reclamation", "action corrective", "capa", "controle", "haccp"],
    numbering: { prefix: "NC" },
    fields: [
      text("number", "Numéro", { readonly: true, span: 2, placeholder: "Automatique" }),
      text("title", "Problème constaté", { required: true, span: 4 }),
      date("date", "Date", { default: today }),
      select("origin", "Origine", [S("reception", "Réception fournisseur"), S("production", "Production"), S("client", "Retour client"), S("interne", "Audit interne")], { default: "production" }),
      select("severity", "Gravité", [S("mineure", "Mineure", "info"), S("majeure", "Majeure", "warning"), S("critique", "Critique", "danger")], { default: "mineure" }),
      select("status", "Statut", [S("ouverte", "Ouverte", "danger"), S("analyse", "En analyse", "warning"), S("action", "Action en cours", "info"), S("close", "Close", "success")], { default: "ouverte" }),
      rel("article", "Article", "articles", { span: 3, section: "Traçabilité" }),
      text("lot", "N° de lot", { span: 2, section: "Traçabilité" }),
      rel("fabrication", "Ordre de fabrication", "fabrications", { span: 2, section: "Traçabilité" }),
      rel("fournisseur", "Fournisseur", "fournisseurs", { span: 3, section: "Traçabilité" }),
      rel("client", "Client", "clients", { span: 3, section: "Traçabilité" }),
      area("cause", "Analyse des causes", { section: "Traitement" }),
      area("action", "Action corrective", { section: "Traitement" }),
      rel("responsible", "Responsable", "employes", { span: 3, section: "Traitement" }),
      date("dueDate", "Échéance de l'action", { section: "Traitement" }),
    ],
    columns: ["number", "title", "origin", "severity", "date", "status"],
    title: (r) => r.title || r.number || "Non-conformité",
    subtitle: (r, db) => [r.number, name(db, "articles", r.article)].filter(Boolean).join(" · "),
    statusField: "status",
    dateField: "date",
    kanban: true,
    defaultSort: { key: "date", dir: "desc" },
    facets: ["origin", "severity"],
    actions: [
      { key: "analyse", label: "Démarrer l'analyse", icon: "search", primary: true, when: (r) => r.status === "ouverte", run: (r, c) => { c.db.update("qualite", r.id, { status: "analyse" }); } },
      { key: "close", label: "Clore", icon: "check", when: (r) => r.status !== "close", run: (r, c) => { c.db.update("qualite", r.id, { status: "close" }); c.toast("Non-conformité close", "success"); } },
    ],
  },
  {
    key: "immobilisations",
    label: "Immobilisations",
    singular: "immobilisation",
    feminine: true,
    line: "finance",
    icon: "building",
    description: "Matériel, véhicules, logiciels : tableau d'amortissement linéaire calculé automatiquement.",
    keywords: ["immobilisation", "amortissement", "actif", "investissement", "materiel", "vehicule", "dotation", "valeur nette"],
    fields: [
      text("name", "Désignation", { required: true, span: 4 }),
      select("category", "Catégorie", [
        S("materiel", "Matériel industriel"),
        S("informatique", "Matériel informatique"),
        S("vehicule", "Véhicule"),
        S("mobilier", "Mobilier"),
        S("logiciel", "Logiciel"),
        S("agencement", "Agencements"),
      ], { default: "materiel" }),
      date("acquisitionDate", "Date d'acquisition", { default: today }),
      moneyF("value", "Valeur HT", { required: true }),
      number("duration", "Durée (années)", { default: 5, min: 1, max: 50 }),
      rel("fournisseur", "Fournisseur", "fournisseurs", { span: 3 }),
      text("serial", "N° de série", { span: 3 }),
      area("notes", "Notes"),
      computed("annual", "Dotation annuelle", "money", (r) => round2((Number(r.value) || 0) / Math.max(1, Number(r.duration) || 1))),
      computed("cumul", "Amortissements cumulés", "money", (r) => {
        const start = new Date(String(r.acquisitionDate || today()) + "T12:00:00").getTime();
        const years = Math.max(0, (Date.now() - start) / (365.25 * 86400000));
        const v = Number(r.value) || 0;
        return round2(Math.min(v, (v / Math.max(1, Number(r.duration) || 1)) * years));
      }),
      computed("net", "Valeur nette comptable", "money", (r) => {
        const start = new Date(String(r.acquisitionDate || today()) + "T12:00:00").getTime();
        const years = Math.max(0, (Date.now() - start) / (365.25 * 86400000));
        const v = Number(r.value) || 0;
        return round2(Math.max(0, v - (v / Math.max(1, Number(r.duration) || 1)) * years));
      }),
    ],
    columns: ["name", "category", "acquisitionDate", "value", "annual", "net"],
    title: (r) => r.name || "Immobilisation",
    subtitle: (r) => String(r.acquisitionDate || "").split("-").reverse().join("/"),
    amountField: "value",
    dateField: "acquisitionDate",
    defaultSort: { key: "acquisitionDate", dir: "desc" },
    facets: ["category"],
  },
];

export const COLLECTION_MAP: Record<string, CollectionDef> = Object.fromEntries(COLLECTIONS.map((c) => [c.key, c]));

export function getCollection(key: string): CollectionDef | undefined {
  return COLLECTION_MAP[key];
}

export function fieldOf(coll: CollectionDef, key: string): FieldDef | undefined {
  return coll.fields.find((f) => f.key === key);
}

export function statusOptions(coll: CollectionDef): Option[] {
  if (!coll.statusField) return [];
  return fieldOf(coll, coll.statusField)?.options || [];
}

/** Libellé de statut, en tenant compte des retards (facture échue, devis expiré…). */
export function displayStatus(coll: CollectionDef, r: Rec, db: DBView): Option | undefined {
  if (!coll.statusField) return undefined;
  const v = r[coll.statusField];
  const opt = statusOptions(coll).find((o) => o.value === v);
  if (coll.key === "factures" && ["emise", "partielle"].includes(v) && isOverdue(r.dueDate) && invoiceRemaining(db, r) > 0)
    return { value: "retard", label: "En retard", tone: "danger" };
  if (coll.key === "factures-fournisseurs" && ["validee", "partielle", "a_valider"].includes(v) && isOverdue(r.dueDate) && supplierInvoiceRemaining(db, r) > 0)
    return { value: "retard", label: "Échue", tone: "danger" };
  if (coll.key === "devis" && v === "envoye" && isOverdue(r.validUntil)) return { value: "expire", label: "Expiré", tone: "warning" };
  if (coll.key === "taches" && v !== "termine" && isOverdue(r.due)) return { value: "retard", label: `${opt?.label ?? ""} · en retard`, tone: "danger" };
  return opt;
}

export function newRecordLabel(coll: CollectionDef): string {
  const s = coll.singular;
  const startsVowel = /^[aeéèiouyh]/i.test(s);
  if (coll.feminine) return `Nouvelle ${s}`;
  return startsVowel ? `Nouvel ${s}` : `Nouveau ${s}`;
}
