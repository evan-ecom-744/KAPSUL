// Base de données locale (IndexedDB) + journal d'activité.
// Architecture « local-first » : tout fonctionne hors ligne, la synchronisation
// cloud pourra être branchée derrière ces mêmes fonctions.
import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import { del as idbDel, get as idbGet, set as idbSet } from "idb-keyval";
import type { Activity, ActionCtx, CompanySettings, DBView, ID, Rec, Settings } from "./types";
import { getCollection } from "./schema";
import { invoiceCredited, invoicePaid, supplierInvoicePaid } from "./calc";
import { pad, round2, todayISO, uid } from "./format";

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

type Data = Record<string, Record<ID, Rec>>;

export interface Snapshot {
  data: Data;
  counters: Record<string, number>;
  settings: Settings;
  activity: Activity[];
}

export interface DBState extends Snapshot {
  onboarded: boolean;
  demo: boolean;
  hydrated: boolean;
  create: (collection: string, data: Record<string, unknown>) => Rec;
  update: (collection: string, id: ID, patch: Record<string, unknown>) => Rec | undefined;
  remove: (collection: string, id: ID) => void;
  setSettings: (patch: Partial<Settings> & { company?: Partial<CompanySettings> }) => void;
  log: (a: Omit<Activity, "id" | "at">) => void;
  loadSnapshot: (s: Snapshot, opts: { demo: boolean }) => void;
  startEmpty: (company: Partial<CompanySettings>, user?: Partial<Settings["user"]>) => void;
  wipe: () => void;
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

export const useDB = create<DBState>()(
  persist(
    (set, get) => {
      const baseCtx = (): ActionCtx => ({
        db: {
          create: (c, d) => get().create(c, d),
          update: (c, id, p) => get().update(c, id, p),
          remove: (c, id) => get().remove(c, id),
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
        onboarded: false,
        demo: false,
        hydrated: false,

        create: (collection, input) => {
          const def = getCollection(collection);
          const raw = applyDefaults(collection, input);
          let data = stripVirtual(collection, raw);
          if (def?.beforeSave) data = def.beforeSave(data, viewOf(get().data), true);
          if (def?.numbering && !data.number) {
            const year = String(data.date || todayISO()).slice(0, 4);
            const key = `${def.numbering.prefix}-${year}`;
            const n = (get().counters[key] || 0) + 1;
            set((s) => ({ counters: { ...s.counters, [key]: n } }));
            data.number = `${def.numbering.prefix}-${year}-${pad(n, 4)}`;
          }
          const now = new Date().toISOString();
          const rec: Rec = { ...data, id: uid(), createdAt: now, updatedAt: now };
          putRecord(collection, rec);
          if (def) get().log({ verb: "create", collection, recordId: rec.id, label: def.title(rec, viewOf(get().data)) });
          def?.afterCreate?.(rec, baseCtx(), raw);
          afterChange(collection, undefined, rec);
          return get().data[collection][rec.id];
        },

        update: (collection, id, patch) => {
          const def = getCollection(collection);
          const prev = get().data[collection]?.[id];
          if (!prev) return undefined;
          let data: Record<string, unknown> = stripVirtual(collection, { ...prev, ...patch });
          if (def?.beforeSave) data = def.beforeSave(data, viewOf(get().data), false);
          const rec = { ...(data as Rec), id, createdAt: prev.createdAt, updatedAt: new Date().toISOString() };
          putRecord(collection, rec);
          const statusKey = def?.statusField;
          if (def && statusKey && patch[statusKey] !== undefined && patch[statusKey] !== prev[statusKey]) {
            const opt = def.fields.find((f) => f.key === statusKey)?.options?.find((o) => o.value === patch[statusKey]);
            get().log({ verb: "action", collection, recordId: id, label: `${def.title(rec, viewOf(get().data))} → ${opt?.label ?? patch[statusKey]}` });
          } else if (def && Object.keys(patch).length > 1) {
            get().log({ verb: "update", collection, recordId: id, label: def.title(rec, viewOf(get().data)) });
          }
          afterChange(collection, prev, rec);
          return get().data[collection][id];
        },

        remove: (collection, id) => {
          const prev = get().data[collection]?.[id];
          if (!prev) return;
          set((s) => {
            const next = { ...(s.data[collection] || {}) };
            delete next[id];
            return { data: { ...s.data, [collection]: next } };
          });
          const def = getCollection(collection);
          if (def) get().log({ verb: "delete", collection, label: def.title(prev, viewOf(get().data)) });
          afterChange(collection, prev, undefined);
        },

        setSettings: (patch) =>
          set((s) => ({
            settings: {
              ...s.settings,
              ...patch,
              company: { ...s.settings.company, ...(patch.company || {}) },
              invoice: { ...s.settings.invoice, ...(patch.invoice || {}) },
              user: { ...s.settings.user, ...(patch.user || {}) },
            },
          })),

        log: (a) =>
          set((s) => ({
            activity: [{ ...a, id: uid(), at: new Date().toISOString() }, ...s.activity].slice(0, 250),
          })),

        loadSnapshot: (snap, opts) =>
          set({
            data: snap.data,
            counters: snap.counters,
            settings: { ...DEFAULT_SETTINGS, ...snap.settings },
            activity: snap.activity || [],
            onboarded: true,
            demo: opts.demo,
          }),

        startEmpty: (company, user) =>
          set({
            data: {},
            counters: {},
            activity: [],
            settings: {
              ...DEFAULT_SETTINGS,
              company: { ...EMPTY_COMPANY, ...company },
              user: { ...DEFAULT_SETTINGS.user, ...(user || {}) },
            },
            onboarded: true,
            demo: false,
          }),

        wipe: () => set({ data: {}, counters: {}, activity: [], settings: DEFAULT_SETTINGS, onboarded: false, demo: false }),
      };
    },
    {
      name: "erp-reseau-v1",
      version: 1,
      storage: createJSONStorage(() => (typeof window !== "undefined" && "indexedDB" in window ? idbStorage : noopStorage)),
      partialize: (s) => ({
        data: s.data,
        counters: s.counters,
        settings: s.settings,
        activity: s.activity,
        onboarded: s.onboarded,
        demo: s.demo,
      }),
      onRehydrateStorage: () => () => {
        useDB.setState({ hydrated: true });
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
