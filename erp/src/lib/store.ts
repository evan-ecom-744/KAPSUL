// Base de données locale (IndexedDB), journal d'activité, journal d'audit chaîné,
// scellement des documents fiscaux, préférences et personnalisation.
// Architecture « local-first » : tout fonctionne hors ligne, la synchronisation
// cloud pourra être branchée derrière ces mêmes fonctions.
import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import { del as idbDel, get as idbGet, set as idbSet } from "idb-keyval";
import type {
  Activity,
  ActionCtx,
  AppUser,
  AuditEntry,
  CompanySettings,
  Customization,
  DBView,
  FiscalSeal,
  ID,
  Prefs,
  Rec,
  SecuritySettings,
  Settings,
  VisualReport,
} from "./types";
import { getCollection } from "./schema";
import { invoiceCredited, invoicePaid, supplierInvoicePaid } from "./calc";
import { pad, round2, todayISO, uid } from "./format";
import { auditHash, FISCAL, FISCAL_MUTABLE, isFiscalLocked, sealHash } from "./chain";

// ——— Stockage IndexedDB avec écriture différée ———
const pending = new Map<string, ReturnType<typeof setTimeout>>();
const idbStorage: StateStorage = {
  getItem: async (name) => ((await idbGet(name)) as string | undefined) ?? null,
  setItem: (name, value) => {
    const t = pending.get(name);
    if (t) clearTimeout(t);
    pending.set(
      name,
      setTimeout(() => {
        pending.delete(name);
        void idbSet(name, value);
      }, 250),
    );
  },
  removeItem: async (name) => {
    await idbDel(name);
  },
};
const noopStorage: StateStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

/** Évènements du store (refus de modification d'un document scellé…), écoutés par l'interface. */
export const storeEvents: EventTarget = typeof window !== "undefined" ? new EventTarget() : ({ dispatchEvent: () => true, addEventListener: () => {}, removeEventListener: () => {} } as unknown as EventTarget);
function notify(message: string) {
  storeEvents.dispatchEvent(new CustomEvent("blocked", { detail: message }));
}

export const EMPTY_COMPANY: CompanySettings = {
  name: "",
  legalForm: "SAS",
  capital: "",
  siren: "",
  siret: "",
  tva: "",
  naf: "",
  rcs: "",
  address: "",
  zip: "",
  city: "",
  country: "France",
  email: "",
  phone: "",
  website: "",
  iban: "",
  bic: "",
  bank: "",
  activity: "",
};

export const DEFAULT_SETTINGS: Settings = {
  company: EMPTY_COMPANY,
  invoice: {
    paymentTermsDays: 30,
    latePenalty: "En cas de retard de paiement, pénalités au taux de 3 fois le taux d'intérêt légal",
    footer: "",
    defaultNote: "Merci pour votre confiance.",
    vatOnDebits: false,
    defaultVat: 20,
    vatExempt: false,
  },
  user: { name: "Vous", role: "Gérant(e)" },
};

export const DEFAULT_PREFS: Prefs = {
  theme: "horizon",
  density: "confort",
  dashboard: null,
  favorites: [],
  blob: { name: "Bulle", hidden: false, x: null, y: null },
  tipsSeen: [],
};

export const DEFAULT_CUSTOM: Customization = { fields: {}, layout: {} };

type Data = Record<string, Record<ID, Rec>>;

export interface Snapshot {
  data: Data;
  counters: Record<string, number>;
  settings: Settings;
  activity: Activity[];
  prefs?: Prefs;
  custom?: Customization;
  users?: AppUser[];
  security?: SecuritySettings;
  audit?: AuditEntry[];
  seals?: FiscalSeal[];
  reports?: VisualReport[];
}

export interface DBState extends Required<Snapshot> {
  onboarded: boolean;
  demo: boolean;
  hydrated: boolean;
  /** Écran verrouillé (non persisté). */
  locked: boolean;
  create: (collection: string, data: Record<string, unknown>) => Rec;
  update: (collection: string, id: ID, patch: Record<string, unknown>) => Rec | undefined;
  remove: (collection: string, id: ID) => boolean;
  setSettings: (patch: Partial<Settings> & { company?: Partial<CompanySettings> }) => void;
  setPrefs: (patch: Partial<Prefs>) => void;
  log: (a: Omit<Activity, "id" | "at">) => void;
  audit_: (action: string, label: string, o?: { collection?: string; recordId?: string; changes?: string }) => void;
  loadSnapshot: (s: Snapshot, opts: { demo: boolean }) => void;
  startEmpty: (company: Partial<CompanySettings>, user?: Partial<Settings["user"]>) => void;
  wipe: () => void;
  setLocked: (v: boolean) => void;
}

// ——— Vues mémoïsées ———
const listCache = new WeakMap<object, Rec[]>();
const EMPTY: Rec[] = [];
export function listOf(map: Record<ID, Rec> | undefined): Rec[] {
  if (!map) return EMPTY;
  const hit = listCache.get(map);
  if (hit) return hit;
  const arr = Object.values(map);
  listCache.set(map, arr);
  return arr;
}

const viewCache = new WeakMap<object, DBView>();
export function viewOf(data: Data): DBView {
  const hit = viewCache.get(data);
  if (hit) return hit;
  const v: DBView = {
    list: (c) => listOf(data[c]),
    get: (c, id) => (id ? data[c]?.[id] : undefined),
  };
  viewCache.set(data, v);
  return v;
}

function applyDefaults(collection: string, input: Record<string, unknown>): Record<string, unknown> {
  const def = getCollection(collection);
  if (!def) return input;
  const out: Record<string, unknown> = { ...input };
  for (const f of def.fields) {
    if (f.compute) continue;
    if (out[f.key] === undefined && f.default !== undefined) {
      out[f.key] = typeof f.default === "function" ? (f.default as () => unknown)() : f.default;
    }
  }
  return out;
}

function stripVirtual(collection: string, input: Record<string, unknown>): Record<string, unknown> {
  const def = getCollection(collection);
  if (!def) return input;
  const out = { ...input };
  for (const f of def.fields) {
    if (f.createOnly || (f.compute && !["totalHT", "totalTVA", "totalTTC"].includes(f.key))) delete out[f.key];
  }
  return out;
}

/** Une facture/un avoir en brouillon n'a pas encore de numéro : la numérotation reste continue. */
function needsNumber(collection: string, data: Record<string, unknown>): boolean {
  const def = getCollection(collection);
  if (!def?.numbering || data.number) return false;
  const f = FISCAL[collection];
  if (f && f.draft !== null && (data.status === f.draft || data.status === "annulee")) return false;
  return true;
}

function nextNumber(counters: Record<string, number>, prefix: string, dateISO: string): { key: string; n: number; number: string } {
  const year = String(dateISO || todayISO()).slice(0, 4);
  const key = `${prefix}-${year}`;
  const n = (counters[key] || 0) + 1;
  return { key, n, number: `${prefix}-${year}-${pad(n, 4)}` };
}

function partnerName(data: Data, rec: Rec): string {
  const c = rec.client ? data.clients?.[rec.client] : undefined;
  return String(c?.name || "");
}

/** Construit les scellements de tous les documents fiscaux émis (ordre chronologique). */
export function buildSeals(data: Data, existing: FiscalSeal[] = []): FiscalSeal[] {
  const seals = [...existing];
  const known = new Set(seals.map((s) => `${s.coll}:${s.recId}`));
  const todo: { coll: string; rec: Rec }[] = [];
  for (const coll of Object.keys(FISCAL)) {
    for (const rec of Object.values(data[coll] || {})) {
      if (!known.has(`${coll}:${rec.id}`) && rec.number && isFiscalLocked(coll, rec)) todo.push({ coll, rec });
    }
  }
  todo.sort((a, b) => String(a.rec.date).localeCompare(String(b.rec.date)) || String(a.rec.number).localeCompare(String(b.rec.number)));
  for (const { coll, rec } of todo) {
    const base = {
      coll,
      recId: rec.id,
      number: String(rec.number),
      date: String(rec.date || ""),
      ttc: round2(Number(rec.totalTTC) || 0),
      partner: partnerName(data, rec),
      at: String(rec.createdAt || new Date().toISOString()),
      prev: seals.length ? seals[seals.length - 1].hash : "GENESIS",
    };
    seals.push({ ...base, id: uid(), hash: sealHash(base) });
  }
  return seals;
}

function diffSummary(prev: Rec, next: Record<string, unknown>): string {
  const def = getCollection(String(next.__coll || ""));
  void def;
  const out: string[] = [];
  for (const k of Object.keys(next)) {
    if (["updatedAt", "createdAt", "id", "__coll"].includes(k)) continue;
    const a = prev[k];
    const b = next[k];
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    const show = (v: unknown) => (v === undefined || v === null || v === "" ? "∅" : typeof v === "object" ? "…" : String(v).slice(0, 40));
    out.push(`${k}: ${show(a)} → ${show(b)}`);
    if (out.length >= 6) break;
  }
  return out.join(" ; ");
}

const defaultUsers = (name: string): AppUser[] => [{ id: "u_admin", name: name || "Administrateur", role: "admin", active: true }];
const defaultSecurity = (): SecuritySettings => ({ lockEnabled: false, autoLockMinutes: 15, currentUserId: "u_admin" });

/** Migration d'anciennes données : catégories texte → fiches catégories. */
function migrateData(data: Data): Data {
  const arts = Object.values(data.articles || {});
  if (!arts.some((a) => a.category && !data.categories?.[a.category])) return data;
  const cats: Record<ID, Rec> = { ...(data.categories || {}) };
  const byName = new Map(Object.values(cats).map((c) => [String(c.name).toLowerCase(), c.id]));
  const palette = ["#7c3aed", "#2563eb", "#db2777", "#f97316", "#10b981", "#06b6d4", "#eab308", "#64748b"];
  const now = new Date().toISOString();
  const articles: Record<ID, Rec> = { ...(data.articles || {}) };
  for (const a of arts) {
    if (!a.category || cats[a.category]) continue;
    const label = String(a.category);
    let cid = byName.get(label.toLowerCase());
    if (!cid) {
      cid = `cat_${label.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "_")}`;
      cats[cid] = { id: cid, name: label, color: palette[byName.size % palette.length], createdAt: now, updatedAt: now };
      byName.set(label.toLowerCase(), cid);
    }
    articles[a.id] = { ...a, category: cid };
  }
  return { ...data, categories: cats, articles };
}

export const useDB = create<DBState>()(
  persist(
    (set, get) => {
      const baseCtx = (): ActionCtx => ({
        db: {
          create: (c, d) => get().create(c, d),
          update: (c, id, p) => get().update(c, id, p),
          remove: (c, id) => void get().remove(c, id),
          get: (c, id) => (id ? get().data[c]?.[id] : undefined),
          list: (c) => listOf(get().data[c]),
        },
        navigate: () => {},
        toast: () => {},
        prompt: async () => null,
        confirm: async () => false,
        openModal: () => {},
      });

      const putRecord = (collection: string, rec: Rec) =>
        set((s) => ({ data: { ...s.data, [collection]: { ...(s.data[collection] || {}), [rec.id]: rec } } }));

      const userName = () => {
        const s = get();
        return s.users.find((u) => u.id === s.security.currentUserId)?.name || s.settings.user.name || "Utilisateur";
      };

      const seal = (collection: string, rec: Rec) => {
        if (!isFiscalLocked(collection, rec) || !rec.number) return;
        const s = get();
        if (s.seals.some((x) => x.coll === collection && x.recId === rec.id)) return;
        set({ seals: buildSeals(s.data, s.seals) });
        get().audit_("scellement", `${rec.number} scellé (${round2(Number(rec.totalTTC) || 0).toFixed(2)} € TTC)`, { collection, recordId: rec.id });
      };

      /** Recalcule le statut des factures après un paiement ou un avoir. */
      const syncInvoice = (id: ID | undefined) => {
        if (!id) return;
        const inv = get().data.factures?.[id];
        if (!inv || inv.status === "brouillon" || inv.status === "annulee") return;
        const v = viewOf(get().data);
        const paid = invoicePaid(v, id);
        const credited = invoiceCredited(v, id);
        const remaining = round2((Number(inv.totalTTC) || 0) - paid - credited);
        const status = remaining <= 0.009 ? "payee" : paid > 0 || credited > 0 ? "partielle" : "emise";
        if (status !== inv.status) putRecord("factures", { ...inv, status, updatedAt: new Date().toISOString() });
      };
      const syncSupplierInvoice = (id: ID | undefined) => {
        if (!id) return;
        const inv = get().data["factures-fournisseurs"]?.[id];
        if (!inv) return;
        const paid = supplierInvoicePaid(viewOf(get().data), id);
        const remaining = round2((Number(inv.totalTTC) || 0) - paid);
        let status = inv.status;
        if (remaining <= 0.009 && paid > 0) status = "payee";
        else if (paid > 0) status = "partielle";
        else if (status === "payee" || status === "partielle") status = "validee";
        if (status !== inv.status) putRecord("factures-fournisseurs", { ...inv, status, updatedAt: new Date().toISOString() });
      };
      const afterChange = (collection: string, before?: Rec, after?: Rec) => {
        if (collection === "paiements") {
          syncInvoice(before?.facture);
          syncInvoice(after?.facture);
          syncSupplierInvoice(before?.factureFournisseur);
          syncSupplierInvoice(after?.factureFournisseur);
        }
        if (collection === "avoirs") {
          syncInvoice(before?.facture);
          syncInvoice(after?.facture);
        }
      };

      return {
        data: {},
        counters: {},
        settings: DEFAULT_SETTINGS,
        activity: [],
        prefs: DEFAULT_PREFS,
        custom: DEFAULT_CUSTOM,
        users: defaultUsers("Vous"),
        security: defaultSecurity(),
        audit: [],
        seals: [],
        reports: [],
        onboarded: false,
        demo: false,
        hydrated: false,
        locked: false,

        audit_: (action, label, o = {}) => {
          const s = get();
          const base = { id: uid(), at: new Date().toISOString(), user: userName(), action, label, collection: o.collection, recordId: o.recordId, changes: o.changes, prev: s.audit[0]?.hash || "GENESIS" };
          const entry: AuditEntry = { ...base, hash: auditHash(base) };
          set({ audit: [entry, ...s.audit].slice(0, 5000) });
        },

        create: (collection, input) => {
          const def = getCollection(collection);
          const raw = applyDefaults(collection, input);
          let data = stripVirtual(collection, raw);
          if (def?.beforeSave) data = def.beforeSave(data, viewOf(get().data), true);
          if (def?.numbering && needsNumber(collection, data)) {
            const nn = nextNumber(get().counters, def.numbering.prefix, String(data.date || todayISO()));
            set((s) => ({ counters: { ...s.counters, [nn.key]: nn.n } }));
            data.number = nn.number;
          }
          const now = new Date().toISOString();
          const rec: Rec = { ...data, id: uid(), createdAt: now, updatedAt: now };
          putRecord(collection, rec);
          if (def) {
            const label = def.title(rec, viewOf(get().data));
            get().log({ verb: "create", collection, recordId: rec.id, label });
            get().audit_("création", `${def.singular} « ${label} »`, { collection, recordId: rec.id });
          }
          def?.afterCreate?.(rec, baseCtx(), raw);
          afterChange(collection, undefined, rec);
          seal(collection, get().data[collection][rec.id]);
          return get().data[collection][rec.id];
        },

        update: (collection, id, patchIn) => {
          const def = getCollection(collection);
          const prev = get().data[collection]?.[id];
          if (!prev) return undefined;
          let patch = patchIn;
          // Inaltérabilité : un document fiscal émis ne se modifie plus (seuls quelques champs de suivi).
          if (isFiscalLocked(collection, prev)) {
            const allowed: Record<string, unknown> = {};
            let blocked = false;
            for (const [k, v] of Object.entries(patchIn)) {
              if (FISCAL_MUTABLE.has(k) || ["id", "createdAt", "updatedAt"].includes(k)) {
                if (k === "status" && FISCAL[collection]?.draft && v === FISCAL[collection].draft) {
                  blocked = true;
                  continue;
                }
                allowed[k] = v;
              } else if (JSON.stringify(prev[k]) !== JSON.stringify(v)) blocked = true;
            }
            if (blocked) notify(`${prev.number || "Ce document"} est scellé : il ne peut plus être modifié. Pour corriger, créez un avoir.`);
            patch = allowed;
            if (!Object.keys(patch).length) return prev;
          }
          let data: Record<string, unknown> = stripVirtual(collection, { ...prev, ...patch });
          if (def?.beforeSave) data = def.beforeSave(data, viewOf(get().data), false);
          // Numéro attribué à l'émission (numérotation chronologique et continue).
          if (def?.numbering && FISCAL[collection] && !data.number && needsNumber(collection, data)) {
            const issued = Object.values(get().data[collection] || {}).filter((r) => r.number && r.id !== id);
            const lastDate = issued.reduce((m, r) => (String(r.date) > m ? String(r.date) : m), "");
            if (lastDate && String(data.date || "") < lastDate) data.date = todayISO();
            const nn = nextNumber(get().counters, def.numbering.prefix, String(data.date || todayISO()));
            set((s) => ({ counters: { ...s.counters, [nn.key]: nn.n } }));
            data.number = nn.number;
          }
          const rec = { ...(data as Rec), id, createdAt: prev.createdAt, updatedAt: new Date().toISOString() };
          putRecord(collection, rec);
          const statusKey = def?.statusField;
          const changes = diffSummary(prev, rec);
          if (def && statusKey && patch[statusKey] !== undefined && patch[statusKey] !== prev[statusKey]) {
            const opt = def.fields.find((f) => f.key === statusKey)?.options?.find((o) => o.value === patch[statusKey]);
            const label = `${def.title(rec, viewOf(get().data))} → ${opt?.label ?? patch[statusKey]}`;
            get().log({ verb: "action", collection, recordId: id, label });
            get().audit_("statut", label, { collection, recordId: id, changes });
          } else if (def && changes) {
            if (Object.keys(patch).length > 1) get().log({ verb: "update", collection, recordId: id, label: def.title(rec, viewOf(get().data)) });
            get().audit_("modification", `${def.singular} « ${def.title(rec, viewOf(get().data))} »`, { collection, recordId: id, changes });
          }
          afterChange(collection, prev, rec);
          seal(collection, get().data[collection][id]);
          return get().data[collection][id];
        },

        remove: (collection, id) => {
          const prev = get().data[collection]?.[id];
          if (!prev) return false;
          if (FISCAL[collection] && (prev.number || FISCAL[collection].draft === null)) {
            notify("Document comptable : suppression interdite (conservation obligatoire 10 ans). Utilisez un avoir ou l'annulation.");
            return false;
          }
          set((s) => {
            const next = { ...(s.data[collection] || {}) };
            delete next[id];
            return { data: { ...s.data, [collection]: next } };
          });
          const def = getCollection(collection);
          if (def) {
            const label = def.title(prev, viewOf(get().data));
            get().log({ verb: "delete", collection, label });
            get().audit_("suppression", `${def.singular} « ${label} »`, { collection, recordId: id });
          }
          afterChange(collection, prev, undefined);
          return true;
        },

        setSettings: (patch) => {
          set((s) => ({
            settings: {
              ...s.settings,
              ...patch,
              company: { ...s.settings.company, ...(patch.company || {}) },
              invoice: { ...s.settings.invoice, ...(patch.invoice || {}) },
              user: { ...s.settings.user, ...(patch.user || {}) },
            },
          }));
        },

        setPrefs: (patch) => set((s) => ({ prefs: { ...s.prefs, ...patch } })),

        log: (a) =>
          set((s) => ({
            activity: [{ ...a, id: uid(), at: new Date().toISOString() }, ...s.activity].slice(0, 250),
          })),

        loadSnapshot: (snap, opts) => {
          const data = migrateData(snap.data);
          const settings = { ...DEFAULT_SETTINGS, ...snap.settings };
          set({
            data,
            counters: snap.counters,
            settings,
            activity: snap.activity || [],
            prefs: { ...DEFAULT_PREFS, ...(snap.prefs || {}), blob: { ...DEFAULT_PREFS.blob, ...(snap.prefs?.blob || {}) } },
            custom: snap.custom || DEFAULT_CUSTOM,
            users: snap.users?.length ? snap.users : defaultUsers(settings.user.name),
            security: { ...defaultSecurity(), ...(snap.security || {}) },
            audit: snap.audit || [],
            seals: snap.seals?.length ? snap.seals : buildSeals(data),
            reports: snap.reports || [],
            onboarded: true,
            demo: opts.demo,
            locked: false,
          });
          get().audit_(opts.demo ? "démo" : "restauration", opts.demo ? "Chargement des données de démonstration" : "Restauration d'une sauvegarde");
        },

        startEmpty: (company, user) => {
          const name = user?.name || DEFAULT_SETTINGS.user.name;
          set({
            data: {},
            counters: {},
            activity: [],
            settings: {
              ...DEFAULT_SETTINGS,
              company: { ...EMPTY_COMPANY, ...company },
              user: { ...DEFAULT_SETTINGS.user, ...(user || {}) },
            },
            prefs: DEFAULT_PREFS,
            custom: DEFAULT_CUSTOM,
            users: defaultUsers(name),
            security: defaultSecurity(),
            audit: [],
            seals: [],
            reports: [],
            onboarded: true,
            demo: false,
            locked: false,
          });
          get().audit_("ouverture", "Création de l'espace de travail");
        },

        wipe: () =>
          set({
            data: {},
            counters: {},
            activity: [],
            settings: DEFAULT_SETTINGS,
            prefs: DEFAULT_PREFS,
            custom: DEFAULT_CUSTOM,
            users: defaultUsers("Vous"),
            security: defaultSecurity(),
            audit: [],
            seals: [],
            reports: [],
            onboarded: false,
            demo: false,
            locked: false,
          }),

        setLocked: (v) => set({ locked: v }),
      };
    },
    {
      name: "erp-reseau-v1",
      version: 2,
      storage: createJSONStorage(() => (typeof window !== "undefined" && "indexedDB" in window ? idbStorage : noopStorage)),
      partialize: (s) => ({
        data: s.data,
        counters: s.counters,
        settings: s.settings,
        activity: s.activity,
        prefs: s.prefs,
        custom: s.custom,
        users: s.users,
        security: s.security,
        audit: s.audit,
        seals: s.seals,
        reports: s.reports,
        onboarded: s.onboarded,
        demo: s.demo,
      }),
      migrate: (persisted, version) => {
        const p = (persisted || {}) as Partial<DBState>;
        if (version < 2) {
          const data = migrateData(p.data || {});
          return {
            ...p,
            data,
            prefs: DEFAULT_PREFS,
            custom: DEFAULT_CUSTOM,
            users: defaultUsers(p.settings?.user?.name || "Vous"),
            security: defaultSecurity(),
            audit: [],
            seals: buildSeals(data),
            reports: [],
          } as unknown as DBState;
        }
        return p as DBState;
      },
      onRehydrateStorage: () => () => {
        const s = useDB.getState();
        useDB.setState({ hydrated: true, locked: !!s.security?.lockEnabled && s.users.some((u) => !!u.pinHash) });
      },
    },
  ),
);

// ——— Accès hors React ———
export const db = {
  view: () => viewOf(useDB.getState().data),
  list: (c: string) => listOf(useDB.getState().data[c]),
  get: (c: string, id: ID | undefined | null) => (id ? useDB.getState().data[c]?.[id] : undefined),
  create: (c: string, d: Record<string, unknown>) => useDB.getState().create(c, d),
  update: (c: string, id: ID, p: Record<string, unknown>) => useDB.getState().update(c, id, p),
  remove: (c: string, id: ID) => useDB.getState().remove(c, id),
};

export function snapshotOf(s: DBState): Snapshot {
  return {
    data: s.data,
    counters: s.counters,
    settings: s.settings,
    activity: s.activity,
    prefs: s.prefs,
    custom: s.custom,
    users: s.users,
    security: s.security,
    audit: s.audit,
    seals: s.seals,
    reports: s.reports,
  };
}

// ——— Hooks ———
export function useList(collection: string): Rec[] {
  return useDB((s) => listOf(s.data[collection]));
}

export function useRecord(collection: string, id: ID | undefined | null): Rec | undefined {
  return useDB((s) => (id ? s.data[collection]?.[id] : undefined));
}

export function useView(): DBView {
  return useDB((s) => viewOf(s.data));
}

export function useSettings(): Settings {
  return useDB((s) => s.settings);
}

export function usePrefs(): Prefs {
  return useDB((s) => s.prefs);
}
