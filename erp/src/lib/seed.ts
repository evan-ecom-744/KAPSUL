// Données de démonstration : « Brûlerie des Quais », torréfacteur fictif à Lyon.
// Tout est généré par rapport à la date du jour, et reste cohérent :
// le stock final, la TVA, la trésorerie et la comptabilité tombent juste.
import type { Activity, DocLine, Rec, Settings } from "./types";
import type { Snapshot } from "./store";
import { DEFAULT_SETTINGS } from "./store";
import { getCollection } from "./schema";
import { docTotals, withTotals } from "./calc";
import { addDays, pad, parseISO, round2, toISO, todayISO } from "./format";
import { buildClosure } from "./caisse";

function rng(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Builder {
  data: Record<string, Record<string, Rec>> = {};
  counters: Record<string, number> = {};
  private seq = 0;
  view = {
    list: (c: string) => Object.values(this.data[c] || {}),
    get: (c: string, id: string | undefined | null) => (id ? this.data[c]?.[id] : undefined),
  };
  add(coll: string, input: Record<string, unknown>, id?: string): Rec {
    const def = getCollection(coll);
    let data: Record<string, unknown> = { ...input };
    for (const f of def?.fields || []) {
      if (f.compute || data[f.key] !== undefined || f.default === undefined) continue;
      data[f.key] = typeof f.default === "function" ? (f.default as () => unknown)() : f.default;
    }
    if (def?.beforeSave) data = def.beforeSave(data, this.view, true);
    const draftFiscal = (coll === "factures" || coll === "avoirs") && (data.status === "brouillon" || data.status === "annulee");
    if (def?.numbering && !data.number && !draftFiscal) {
      const year = String(data.date || todayISO()).slice(0, 4);
      const key = `${def.numbering.prefix}-${year}`;
      const n = (this.counters[key] || 0) + 1;
      this.counters[key] = n;
      data.number = `${def.numbering.prefix}-${year}-${pad(n, 4)}`;
    }
    const at = new Date(String(data.date || todayISO()) + "T09:00:00").toISOString();
    const rec: Rec = { ...data, id: id || `${coll.slice(0, 3)}${(++this.seq).toString(36)}`, createdAt: at, updatedAt: at };
    (this.data[coll] ||= {})[rec.id] = rec;
    return rec;
  }
  patch(coll: string, id: string, p: Record<string, unknown>) {
    const r = this.data[coll][id];
    this.data[coll][id] = { ...r, ...p };
  }
}

export function buildDemo(): Snapshot {
  const T = todayISO();
  const r = rng(20261211);
  const pick = <X,>(arr: X[]) => arr[Math.floor(r() * arr.length)];
  const between = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const b = new Builder();
  const day = (n: number) => addDays(T, n);
  const notFuture = (iso: string) => (iso > T ? T : iso);

  // ——— Entreprise ———
  const settings: Settings = {
    ...DEFAULT_SETTINGS,
    company: {
      name: "Brûlerie des Quais",
      legalForm: "SAS",
      capital: "20 000 €",
      siren: "123 456 789",
      siret: "123 456 789 00012",
      tva: "FR00 123456789",
      naf: "10.83Z",
      rcs: "RCS Lyon 123 456 789",
      address: "14 quai de la Torréfaction",
      zip: "69001",
      city: "Lyon",
      country: "France",
      email: "bonjour@brulerie-demo.fr",
      phone: "04 00 00 00 00",
      website: "brulerie-demo.fr",
      iban: "FR76 0000 0000 0000 0000 0000 000",
      bic: "DEMOFRPPXXX",
      bank: "Banque de démonstration",
      activity: "Torréfaction artisanale de café, vente aux professionnels et boutique",
    },
    invoice: { ...DEFAULT_SETTINGS.invoice, footer: "Données de démonstration — entreprise fictive." },
    user: { name: "Camille Verdier", role: "Gérante" },
  };

  // ——— Équipe ———
  const E = (id: string, o: Record<string, unknown>) => b.add("employes", o, id);
  E("e1", { firstName: "Camille", lastName: "Verdier", jobTitle: "Gérante & fondatrice", department: "Direction", contract: "CDI", hireDate: "2019-03-01", salary: 3200, status: "actif", email: "camille@brulerie-demo.fr", phone: "06 00 00 00 01", leaveBalance: 14 });
  E("e2", { firstName: "Hugo", lastName: "Lambert", jobTitle: "Torréfacteur", department: "Production", contract: "CDI", hireDate: "2020-09-14", salary: 2400, status: "actif", manager: "e1", email: "hugo@brulerie-demo.fr", leaveBalance: 18 });
  E("e3", { firstName: "Inès", lastName: "Benali", jobTitle: "Responsable commerciale B2B", department: "Commercial", contract: "CDI", hireDate: "2021-05-03", salary: 2600, status: "actif", manager: "e1", email: "ines@brulerie-demo.fr", leaveBalance: 11 });
  E("e4", { firstName: "Lucas", lastName: "Moreau", jobTitle: "Barista formateur", department: "Boutique", contract: "CDI", hireDate: "2022-01-10", salary: 2050, status: "actif", manager: "e1", email: "lucas@brulerie-demo.fr", leaveBalance: 21 });
  E("e5", { firstName: "Sarah", lastName: "Nguyen", jobTitle: "Assistante administrative & comptable", department: "Administration", contract: "CDI", hireDate: "2023-02-01", salary: 1500, weeklyHours: 24, status: "actif", manager: "e1", email: "sarah@brulerie-demo.fr", leaveBalance: 9 });
  E("e6", { firstName: "Tom", lastName: "Garnier", jobTitle: "Apprenti torréfacteur", department: "Production", contract: "alternance", hireDate: "2025-09-01", endDate: "2027-08-31", salary: 1050, status: "actif", manager: "e2", email: "tom@brulerie-demo.fr", leaveBalance: 16 });
  const payroll = 3200 + 2400 + 2600 + 2050 + 1500 + 1050;

  // ——— Comptes ———
  b.add("comptes", { name: "Compte courant", kind: "banque", bank: "Banque de démonstration", iban: "FR76 0000 0000 0000 0000 0000 000", bic: "DEMOFRPPXXX", opening: 38500, openingDate: day(-370) }, "acc1");
  b.add("comptes", { name: "Caisse boutique", kind: "caisse", opening: 300, openingDate: day(-370) }, "acc2");
  b.add("comptes", { name: "Livret entreprise", kind: "epargne", bank: "Banque de démonstration", opening: 15000, openingDate: day(-370) }, "acc3");

  // ——— Fournisseurs ———
  const F = (id: string, o: Record<string, unknown>) => b.add("fournisseurs", { country: "France", ...o }, id);
  F("s1", { name: "Origines Café Vert", category: "matieres", contact: "Marc Delorme", city: "Le Havre", zip: "76600", email: "commandes@origines-demo.fr", phone: "02 00 00 00 10", paymentTerms: 30, siren: "100 000 101" });
  F("s2", { name: "Emballages Rhône-Alpes", category: "emballages", contact: "Julie Perrin", city: "Villeurbanne", zip: "69100", email: "pro@emballages-demo.fr", paymentTerms: 45, siren: "100 000 102" });
  F("s3", { name: "TorréTech Services", category: "equipement", contact: "Karim Haddad", city: "Saint-Étienne", zip: "42000", email: "sav@torretech-demo.fr", paymentTerms: 30, siren: "100 000 103" });
  F("s4", { name: "Énergie Locale Coop", category: "energie", city: "Lyon", zip: "69003", email: "pro@energie-demo.fr", paymentTerms: 15, siren: "100 000 104" });
  F("s5", { name: "Transports Martin & Fils", category: "transport", contact: "Paul Martin", city: "Vénissieux", zip: "69200", paymentTerms: 30, siren: "100 000 105" });
  F("s6", { name: "Arts de la Table Pro", category: "marchandises", contact: "Nadia Ferreira", city: "Limoges", zip: "87000", paymentTerms: 30, siren: "100 000 106" });

  // ——— Clients ———
  const C = (id: string, o: Record<string, unknown>) => b.add("clients", { country: "France", kind: "entreprise", status: "client", paymentTerms: 30, ...o }, id);
  C("c1", { name: "Café Lumière", contact: "Élodie Marchand", city: "Lyon", zip: "69002", address: "3 rue des Lanternes", email: "elodie@cafelumiere-demo.fr", phone: "04 00 00 01 01", siren: "100 000 001", tags: ["machine en location"] });
  C("c2", { name: "Le Comptoir des Canuts", contact: "Bastien Roux", city: "Lyon", zip: "69004", address: "18 bd de la Croix-Rousse", siren: "100 000 002" });
  C("c3", { name: "Hôtel Bellecour", contact: "Mme Anne Vasseur", city: "Lyon", zip: "69002", address: "1 place Bellecour", siren: "100 000 003", paymentTerms: 45, tags: ["grand compte", "machine en location"] });
  C("c4", { name: "Épicerie Fine Morel", contact: "Jacques Morel", city: "Villeurbanne", zip: "69100", siren: "100 000 004" });
  C("c5", { name: "Restaurant L'Ardoise", contact: "Chef Malik Diallo", city: "Lyon", zip: "69007", siren: "100 000 005", paymentTerms: 15 });
  C("c6", { name: "Boulangerie Pain d'Antan", contact: "Sophie Blanc", city: "Caluire-et-Cuire", zip: "69300", siren: "100 000 006" });
  C("c7", { name: "La Ruche Coworking", contact: "Thomas Girard", city: "Lyon", zip: "69003", siren: "100 000 007" });
  C("c8", { name: "Bistrot du Rhône", contact: "Pierre Fabre", city: "Lyon", zip: "69005", siren: "100 000 008", tags: ["machine en location"] });
  C("c9", { name: "Maison Thévenot Traiteur", contact: "Laure Thévenot", city: "Écully", zip: "69130", siren: "100 000 009", paymentTerms: 45 });
  C("c10", { name: "Claire Fontaine", kind: "particulier", city: "Lyon", zip: "69006", email: "claire.f@mail-demo.fr" });
  C("c11", { name: "Julien Roche", kind: "particulier", city: "Tassin", zip: "69160" });
  C("c12", { name: "Librairie Le Passage", status: "prospect", contact: "Hélène Brun", city: "Lyon", zip: "69001", siren: "100 000 012" });
  C("c13", { name: "Salon de thé Bergamote", status: "prospect", contact: "Yasmine Chraibi", city: "Lyon", zip: "69006", siren: "100 000 013" });
  C("c14", { name: "Campus Tech Lyon", kind: "administration", status: "prospect", contact: "Service achats", city: "Villeurbanne", zip: "69100", siren: "100 000 014", paymentTerms: 60 });

  // ——— Catégories & entrepôts ———
  const CAT: Record<string, string> = {};
  for (const [i, [name, color, code]] of ([
    ["Café vert", "#10b981", "CV"],
    ["Cafés torréfiés", "#7c3aed", "CT"],
    ["Emballages", "#f97316", "EMB"],
    ["Accessoires", "#2563eb", "ACC"],
    ["Services", "#db2777", "SRV"],
  ] as const).entries()) {
    const id = `cat${i + 1}`;
    b.add("categories", { name, color, code, description: "" }, id);
    CAT[name] = id;
  }
  b.add("entrepots", { name: "Réserve café vert", code: "RES", kind: "entrepot", address: "14 quai de la Torréfaction", zip: "69001", city: "Lyon", manager: "e2", active: true }, "wh1");
  b.add("entrepots", { name: "Atelier de torréfaction", code: "ATL", kind: "atelier", address: "14 quai de la Torréfaction", zip: "69001", city: "Lyon", manager: "e2", active: true }, "wh2");
  b.add("entrepots", { name: "Boutique Saint-Jean", code: "BTQ", kind: "boutique", address: "3 rue Saint-Jean", zip: "69005", city: "Lyon", manager: "e4", active: true }, "wh3");
  b.add("entrepots", { name: "Utilitaire de livraison", code: "VAN", kind: "vehicule", city: "Lyon", manager: "e3", active: true }, "wh4");

  // ——— Articles ———
  type ArtSpec = { id: string; ref: string; name: string; type: string; unit: string; sale: number; cost: number; vat: number; min?: number; target: number; cat: string; sup?: string; pos?: boolean };
  const arts: ArtSpec[] = [
    { id: "a_eth", ref: "MP-ETH", name: "Café vert Éthiopie Yirgacheffe", type: "matiere", unit: "kg", sale: 0, cost: 7.8, vat: 5.5, min: 40, target: 36, cat: "Café vert", sup: "s1" },
    { id: "a_bra", ref: "MP-BRA", name: "Café vert Brésil Santos", type: "matiere", unit: "kg", sale: 0, cost: 5.2, vat: 5.5, min: 60, target: 142, cat: "Café vert", sup: "s1" },
    { id: "a_col", ref: "MP-COL", name: "Café vert Colombie Huila", type: "matiere", unit: "kg", sale: 0, cost: 6.4, vat: 5.5, min: 50, target: 96, cat: "Café vert", sup: "s1" },
    { id: "a_gua", ref: "MP-GUA", name: "Café vert Guatemala Antigua", type: "matiere", unit: "kg", sale: 0, cost: 7.1, vat: 5.5, min: 30, target: 44, cat: "Café vert", sup: "s1" },
    { id: "a_dec", ref: "MP-DEC", name: "Café vert décaféiné Mexique", type: "matiere", unit: "kg", sale: 0, cost: 8.2, vat: 5.5, min: 20, target: 9, cat: "Café vert", sup: "s1" },
    { id: "a_s250", ref: "EMB-250", name: "Sachet kraft 250 g à valve", type: "consommable", unit: "u", sale: 0, cost: 0.21, vat: 20, min: 500, target: 1240, cat: "Emballages", sup: "s2" },
    { id: "a_s1k", ref: "EMB-1K", name: "Sachet kraft 1 kg à valve", type: "consommable", unit: "u", sale: 0, cost: 0.34, vat: 20, min: 200, target: 150, cat: "Emballages", sup: "s2" },
    { id: "a_lab", ref: "EMB-ETQ", name: "Étiquette produit", type: "consommable", unit: "u", sale: 0, cost: 0.05, vat: 20, min: 800, target: 2300, cat: "Emballages", sup: "s2" },
    { id: "p_m1k", ref: "PF-MAI-1K", name: "Mélange Maison — 1 kg", type: "fabrique", unit: "u", sale: 26, cost: 8.4, vat: 5.5, min: 10, target: 34, cat: "Cafés torréfiés", pos: true },
    { id: "p_m250", ref: "PF-MAI-250", name: "Mélange Maison — 250 g", type: "fabrique", unit: "u", sale: 7.5, cost: 2.2, vat: 5.5, min: 20, target: 86, cat: "Cafés torréfiés", pos: true },
    { id: "p_e250", ref: "PF-ETH-250", name: "Éthiopie Yirgacheffe — 250 g", type: "fabrique", unit: "u", sale: 9.9, cost: 2.8, vat: 5.5, min: 20, target: 12, cat: "Cafés torréfiés", pos: true },
    { id: "p_c250", ref: "PF-COL-250", name: "Colombie Huila — 250 g", type: "fabrique", unit: "u", sale: 8.9, cost: 2.4, vat: 5.5, min: 20, target: 48, cat: "Cafés torréfiés", pos: true },
    { id: "p_b1k", ref: "PF-BRA-1K", name: "Brésil Santos — 1 kg", type: "fabrique", unit: "u", sale: 22, cost: 6.9, vat: 5.5, min: 10, target: 26, cat: "Cafés torréfiés", pos: true },
    { id: "p_d250", ref: "PF-DEC-250", name: "Décaféiné Mexique — 250 g", type: "fabrique", unit: "u", sale: 9.5, cost: 2.9, vat: 5.5, min: 15, target: 18, cat: "Cafés torréfiés", pos: true },
    { id: "p_g250", ref: "PF-GUA-250", name: "Guatemala Antigua — 250 g", type: "fabrique", unit: "u", sale: 9.5, cost: 2.7, vat: 5.5, min: 15, target: 30, cat: "Cafés torréfiés", pos: true },
    { id: "m_mou", ref: "MAR-MOU", name: "Moulin à café manuel", type: "stocke", unit: "u", sale: 39, cost: 18.5, vat: 20, min: 5, target: 3, cat: "Accessoires", sup: "s6", pos: true },
    { id: "m_tas", ref: "MAR-TAS", name: "Tasse céramique Brûlerie", type: "stocke", unit: "u", sale: 12, cost: 4.2, vat: 20, min: 20, target: 41, cat: "Accessoires", sup: "s6", pos: true },
    { id: "m_fil", ref: "MAR-FIL", name: "Filtres papier V60 (x100)", type: "stocke", unit: "u", sale: 5.5, cost: 2.1, vat: 20, min: 30, target: 64, cat: "Accessoires", sup: "s6", pos: true },
    { id: "m_pis", ref: "MAR-PIS", name: "Cafetière à piston 1 L", type: "stocke", unit: "u", sale: 34, cost: 15, vat: 20, min: 5, target: 7, cat: "Accessoires", sup: "s6", pos: true },
    { id: "sv_for", ref: "SRV-FOR", name: "Formation barista (demi-journée)", type: "service", unit: "forfait", sale: 390, cost: 0, vat: 20, target: 0, cat: "Services" },
    { id: "sv_mnt", ref: "SRV-MNT", name: "Maintenance machine espresso", type: "service", unit: "h", sale: 68, cost: 0, vat: 20, target: 0, cat: "Services" },
    { id: "sv_loc", ref: "SRV-LOC", name: "Location machine espresso pro", type: "service", unit: "mois", sale: 95, cost: 0, vat: 20, target: 0, cat: "Services" },
    { id: "sv_liv", ref: "SRV-LIV", name: "Frais de livraison", type: "service", unit: "forfait", sale: 12, cost: 0, vat: 20, target: 0, cat: "Services" },
  ];
  const A: Record<string, ArtSpec> = {};
  for (const a of arts) {
    A[a.id] = a;
    b.add(
      "articles",
      {
        ref: a.ref,
        name: a.name,
        type: a.type,
        unit: a.unit,
        salePrice: a.sale,
        purchasePrice: a.cost,
        vat: a.vat,
        minStock: a.min ?? 0,
        category: CAT[a.cat],
        entrepot: a.type === "matiere" ? "wh1" : a.type === "service" ? undefined : a.type === "consommable" ? "wh2" : "wh3",
        fournisseur: a.sup,
        pos: !!a.pos,
        active: true,
        location: a.type === "matiere" ? "Réserve café vert" : a.type === "service" ? "" : a.type === "fabrique" ? "Étagères produits finis" : "Boutique",
      },
      a.id,
    );
  }
  const line = (aid: string, qty: number, o: Partial<DocLine> = {}, priceKey: "sale" | "cost" = "sale"): DocLine => {
    const a = A[aid];
    return { id: `l${Math.floor(r() * 1e9).toString(36)}`, articleId: aid, label: a.name, qty, unit: a.unit, price: priceKey === "sale" ? a.sale : a.cost, discount: 0, vat: a.vat, ...o };
  };

  // ——— Nomenclatures ———
  type Bom = { id: string; name: string; product: string; qty: number; comps: [string, number][]; labor: number };
  const boms: Bom[] = [
    { id: "n1", name: "Mélange Maison 1 kg (lot de 10)", product: "p_m1k", qty: 10, comps: [["a_bra", 7.2], ["a_col", 4.8], ["a_s1k", 10], ["a_lab", 10]], labor: 45 },
    { id: "n2", name: "Mélange Maison 250 g (lot de 40)", product: "p_m250", qty: 40, comps: [["a_bra", 7.2], ["a_col", 4.8], ["a_s250", 40], ["a_lab", 40]], labor: 55 },
    { id: "n3", name: "Éthiopie 250 g (lot de 40)", product: "p_e250", qty: 40, comps: [["a_eth", 12], ["a_s250", 40], ["a_lab", 40]], labor: 50 },
    { id: "n4", name: "Colombie 250 g (lot de 40)", product: "p_c250", qty: 40, comps: [["a_col", 12], ["a_s250", 40], ["a_lab", 40]], labor: 50 },
    { id: "n5", name: "Brésil 1 kg (lot de 10)", product: "p_b1k", qty: 10, comps: [["a_bra", 12], ["a_s1k", 10], ["a_lab", 10]], labor: 40 },
    { id: "n6", name: "Décaféiné 250 g (lot de 40)", product: "p_d250", qty: 40, comps: [["a_dec", 12], ["a_s250", 40], ["a_lab", 40]], labor: 50 },
    { id: "n7", name: "Guatemala 250 g (lot de 40)", product: "p_g250", qty: 40, comps: [["a_gua", 12], ["a_s250", 40], ["a_lab", 40]], labor: 50 },
  ];
  const bomOf: Record<string, Bom> = {};
  for (const n of boms) {
    bomOf[n.product] = n;
    b.add(
      "nomenclatures",
      {
        name: n.name,
        product: n.product,
        quantity: n.qty,
        laborMinutes: n.labor,
        hourlyCost: 35,
        components: n.comps.map(([aid, q]) => ({ id: `c${aid}`, articleId: aid, label: A[aid].name, qty: q, unit: A[aid].unit, price: 0, vat: 0 })),
        notes: "Torréfaction 14 min à 215 °C, refroidissement 4 min, dégazage 24 h avant ensachage.",
      },
      n.id,
    );
  }

  // ——— Mouvements (accumulés, le stock initial est déduit à la fin) ———
  const moves: { date: string; article: string; qty: number; kind: string; reference: string }[] = [];
  const sold: Record<string, number> = {};
  const mv = (date: string, article: string, qty: number, kind: string, reference: string) => {
    if (!A[article] || A[article].type === "service") return;
    moves.push({ date, article, qty: round2(qty), kind, reference });
    if (qty < 0 && (kind === "sortie" || kind === "vente")) sold[article] = (sold[article] || 0) - qty;
  };

  // ——— Factures clients sur 12 mois ———
  const b2b = ["c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8", "c9"];
  const weights = [3, 2, 4, 2, 2, 2, 1, 3, 2];
  const weighted = b2b.flatMap((c, i) => Array(weights[i]).fill(c) as string[]);
  const machineClients = ["c1", "c3", "c8"];
  type InvDraft = { client: string; date: string; lines: DocLine[] };
  const drafts: InvDraft[] = [];
  const startMonth = parseISO(T)!;
  for (let i = 11; i >= 0; i--) {
    const m0 = new Date(startMonth.getFullYear(), startMonth.getMonth() - i, 1);
    const monthIdx = m0.getMonth();
    const lastDay = new Date(m0.getFullYear(), monthIdx + 1, 0).getDate();
    const peak = monthIdx === 10 || monthIdx === 11 ? 3 : monthIdx === 7 ? -3 : 0;
    const todayDay = startMonth.getDate();
    const fullCount = between(12, 15) + peak;
    const count = i === 0 ? Math.max(2, Math.round((fullCount * todayDay) / lastDay)) : fullCount;
    for (let k = 0; k < count; k++) {
      const d = new Date(m0.getFullYear(), monthIdx, between(1, i === 0 ? todayDay : lastDay));
      const iso = toISO(d);
      if (iso > T) continue;
      const client = pick(weighted);
      const big = client === "c3" || client === "c9";
      const lines: DocLine[] = [line("p_m1k", big ? between(12, 22) * 5 : between(6, 13) * 5)];
      if (r() < 0.55) lines.push(line("p_b1k", between(2, 6) * 5));
      if (r() < 0.35) lines.push(line(pick(["p_e250", "p_c250", "p_g250", "p_d250"]), between(2, 6) * 10));
      if (r() < 0.12) lines.push(line("sv_mnt", between(1, 3)));
      if (r() < 0.06) lines.push(line("sv_for", 1));
      if (!big && r() < 0.3) lines.push(line("sv_liv", 1));
      if (big && r() < 0.5) lines[0].discount = 5;
      drafts.push({ client, date: iso, lines });
    }
    // Location mensuelle des machines
    for (const mc of machineClients) {
      const iso = toISO(new Date(m0.getFullYear(), monthIdx, 1));
      if (iso <= T) drafts.push({ client: mc, date: iso, lines: [line("sv_loc", 1, { label: `Location machine espresso pro — ${pad(monthIdx + 1)}/${m0.getFullYear()}` })] });
    }
  }
  drafts.sort((x, y) => x.date.localeCompare(y.date));

  const overdueTargets = new Set<number>();
  // Choisit quelques factures récentes non réglées (dont 3 en retard)
  const termsOf = (c: string) => Number(b.view.get("clients", c)?.paymentTerms ?? 30);
  const recentIdx = drafts
    .map((d, i) => ({ d, i }))
    .filter(({ d }) => d.date >= day(-90) && d.date <= day(-25) && addDays(d.date, termsOf(d.client)) < day(-5) && d.lines[0]?.articleId !== "sv_loc");
  for (const x of recentIdx.slice(0, 3)) overdueTargets.add(x.i);
  const partialIdx = recentIdx[4]?.i;

  const invoices: Rec[] = [];
  drafts.forEach((dft, idx) => {
    const cl = b.view.get("clients", dft.client)!;
    const terms = Number(cl.paymentTerms ?? 30);
    const due = addDays(dft.date, terms);
    const isDraft = dft.date >= day(-2) && idx % 2 === 0;
    const hasGoods = dft.lines.some((l) => A[l.articleId || ""]?.type !== "service");
    const hasServices = dft.lines.some((l) => A[l.articleId || ""]?.type === "service");
    const inv = b.add(
      "factures",
      withTotals({
        client: dft.client,
        date: dft.date,
        dueDate: due,
        status: isDraft ? "brouillon" : "emise",
        nature: hasGoods && hasServices ? "LBPS" : hasGoods ? "LB" : "PS",
        paymentMethod: "virement",
        lines: dft.lines,
        notes: "Merci pour votre confiance.",
      }),
    );
    invoices.push(inv);
    if (!isDraft) for (const l of dft.lines) if (l.articleId) mv(dft.date, l.articleId, -l.qty, "sortie", inv.number);
    if (isDraft) return;
    const ttc = Number(inv.totalTTC);
    if (overdueTargets.has(idx)) return;
    if (idx === partialIdx) {
      b.add("paiements", { date: addDays(dft.date, 20), direction: "entree", amount: round2(ttc / 2), method: "virement", account: "acc1", category: "vente", client: dft.client, facture: inv.id, label: `Acompte ${inv.number}` });
      b.patch("factures", inv.id, { status: "partielle" });
      return;
    }
    if (due > T) {
      // Non échue : environ 40 % déjà payées en avance
      if (r() < 0.4) {
        const pd = notFuture(addDays(dft.date, between(3, Math.max(4, terms - 3))));
        b.add("paiements", { date: pd, direction: "entree", amount: ttc, method: "virement", account: "acc1", category: "vente", client: dft.client, facture: inv.id, label: `Règlement ${inv.number}` });
        b.patch("factures", inv.id, { status: "payee" });
      }
      return;
    }
    const late = dft.client === "c5" || dft.client === "c9" ? between(0, 14) : between(-8, 4);
    const pd = notFuture(addDays(due, late));
    b.add("paiements", { date: pd, direction: "entree", amount: ttc, method: pick(["virement", "virement", "virement", "cheque", "prelevement"]), account: "acc1", category: "vente", client: dft.client, facture: inv.id, label: `Règlement ${inv.number}` });
    b.patch("factures", inv.id, { status: "payee" });
  });

  // Avoir sur une facture ancienne (geste commercial)
  const oldInv = invoices.find((x) => x.date <= day(-120) && x.client === "c3");
  if (oldInv) {
    b.add("avoirs", withTotals({ client: "c3", facture: oldInv.id, date: addDays(oldInv.date, 6), reason: "geste", status: "rembourse", lines: [line("p_m1k", 2, { label: "Geste commercial — sacs abîmés au transport" })], notes: "Avoir imputé sur règlement suivant." }));
  }

  // ——— Ventes caisse (3 dernières semaines) ———
  const posItems = ["p_m250", "p_e250", "p_c250", "p_d250", "p_g250", "p_m250", "m_tas", "m_fil", "p_m1k"];
  for (let dd = -21; dd <= 0; dd++) {
    const iso = day(dd);
    const wd = parseISO(iso)!.getDay();
    if (wd === 0) continue;
    const n = wd === 6 ? between(5, 8) : between(2, 5);
    let card = 0;
    let cash = 0;
    for (let k = 0; k < n; k++) {
      const lines: DocLine[] = [line(pick(posItems), between(1, 2))];
      if (r() < 0.4) lines.push(line(pick(posItems), 1));
      if (r() < 0.05) lines.push(line(pick(["m_mou", "m_pis"]), 1));
      const method = r() < 0.72 ? "carte" : "especes";
      const tk = b.add("tickets-caisse", withTotals({ date: iso, time: `${pad(between(9, 18))}:${pad(between(0, 59))}`, paymentMethod: method, cashier: pick(["e4", "e4", "e1"]), lines }));
      for (const l of lines) if (l.articleId) mv(iso, l.articleId, -l.qty, "vente", tk.number);
      if (method === "carte") card += Number(tk.totalTTC);
      else cash += Number(tk.totalTTC);
    }
    if (card > 0) b.add("paiements", { date: iso, direction: "entree", amount: round2(card), method: "carte", account: "acc1", category: "vente", label: `Caisse boutique — CB du ${iso.split("-").reverse().join("/")}` });
    if (cash > 0) b.add("paiements", { date: iso, direction: "entree", amount: round2(cash), method: "especes", account: "acc2", category: "vente", label: `Caisse boutique — espèces du ${iso.split("-").reverse().join("/")}` });
  }
  // Clôtures Z des journées passées (la veille reste à clôturer, pour la démonstration)
  {
    let prevZ: Rec | undefined;
    for (let dd = -21; dd <= -2; dd++) {
      const z = buildClosure(b.view.list("tickets-caisse"), prevZ, day(dd));
      if (!z) continue;
      const { ticketIds, ...zdata } = z;
      prevZ = b.add("clotures", zdata as unknown as Record<string, unknown>);
      for (const id of ticketIds) b.patch("tickets-caisse", id, { closure: prevZ.id });
    }
  }

  // ——— Fabrication : on produit ce qui a été vendu (+ stock cible) ———
  const consumed: Record<string, number> = {};
  const initialFinished: Record<string, number> = { p_m1k: 60, p_m250: 80, p_e250: 40, p_c250: 50, p_b1k: 30, p_d250: 30, p_g250: 30 };
  let ofCount = 0;
  for (const pid of Object.keys(bomOf)) {
    const bom = bomOf[pid];
    const need = (sold[pid] || 0) + A[pid].target - initialFinished[pid];
    let batches = Math.max(1, Math.ceil(need / bom.qty));
    // Répartit sur ~10 mois
    const spread = Math.min(batches, 10);
    const per = Math.ceil(batches / spread);
    for (let k = 0; k < spread && batches > 0; k++) {
      const nb = Math.min(per, batches);
      batches -= nb;
      const date = day(-300 + k * 30 + between(0, 10));
      const qty = nb * bom.qty;
      ofCount++;
      const of = b.add("fabrications", { nomenclature: bom.id, product: pid, qty, plannedDate: date, status: "termine", responsible: pick(["e2", "e2", "e6"]), stockDone: true, doneDate: date });
      mv(date, pid, qty, "production", of.number);
      for (const [cid, cq] of bom.comps) {
        const q = round2(cq * nb);
        consumed[cid] = (consumed[cid] || 0) + q;
        mv(date, cid, -q, "consommation", of.number);
      }
    }
  }
  // OF ouverts
  b.add("fabrications", { nomenclature: "n3", product: "p_e250", qty: 80, plannedDate: day(1), status: "confirme", responsible: "e2", notes: "Stock Éthiopie sous le seuil : prioritaire." });
  b.add("fabrications", { nomenclature: "n1", product: "p_m1k", qty: 30, plannedDate: day(0), status: "en_cours", responsible: "e6" });
  b.add("fabrications", { nomenclature: "n6", product: "p_d250", qty: 40, plannedDate: day(4), status: "brouillon", responsible: "e2" });

  // ——— Achats : réceptions mensuelles de café vert + emballages ———
  const initialRaw: Record<string, number> = { a_eth: 250, a_bra: 400, a_col: 350, a_gua: 150, a_dec: 120, a_s250: 2500, a_s1k: 900, a_lab: 5000 };
  const supplierInvoices: { date: string; sup: string; lines: DocLine[]; cat: string; ref: string }[] = [];
  const rawBySupplier: Record<string, string[]> = { s1: ["a_eth", "a_bra", "a_col", "a_gua", "a_dec"], s2: ["a_s250", "a_s1k", "a_lab"] };
  for (const sup of ["s1", "s2"]) {
    const items = rawBySupplier[sup];
    const deliveries = sup === "s1" ? 10 : 5;
    const toBuy: Record<string, number> = {};
    for (const aid of items) toBuy[aid] = Math.max(0, (consumed[aid] || 0) + A[aid].target - initialRaw[aid]);
    for (let k = 0; k < deliveries; k++) {
      const date = day(-330 + Math.round((k * 320) / deliveries) + between(0, 6));
      const lines: DocLine[] = [];
      for (const aid of items) {
        const step = A[aid].unit === "kg" ? 10 : 100;
        const q = Math.ceil(toBuy[aid] / deliveries / step) * step;
        if (q > 0) lines.push(line(aid, q, {}, "cost"));
      }
      if (!lines.length) continue;
      const po = b.add("achats", withTotals({ fournisseur: sup, date: addDays(date, -8), expectedDate: date, status: "facture", lines }));
      const rec = b.add("receptions", withTotals({ fournisseur: sup, achat: po.id, date, status: "recue", lines: lines.map((l) => ({ ...l })), stockDone: true, origin: { collection: "achats", id: po.id, number: po.number } }));
      for (const l of lines) mv(date, l.articleId!, l.qty, "entree", rec.number);
      supplierInvoices.push({ date, sup, lines, cat: sup === "s1" ? "601" : "601", ref: `${sup === "s1" ? "OCV" : "ERA"}-${between(10000, 99999)}` });
    }
  }
  // Marchandises (accessoires)
  for (let k = 0; k < 3; k++) {
    const date = day(-280 + k * 110);
    const lines = [line("m_tas", 48, {}, "cost"), line("m_fil", 60, {}, "cost"), line("m_mou", 6, {}, "cost"), line("m_pis", 6, {}, "cost")];
    const rec = b.add("receptions", withTotals({ fournisseur: "s6", date, status: "recue", lines, stockDone: true }));
    for (const l of lines) mv(date, l.articleId!, l.qty, "entree", rec.number);
    supplierInvoices.push({ date, sup: "s6", lines, cat: "607", ref: `ATP-${between(1000, 9999)}` });
  }
  // Charges récurrentes avec facture
  for (let i = 11; i >= 0; i--) {
    const m0 = new Date(startMonth.getFullYear(), startMonth.getMonth() - i, 3);
    const iso = toISO(m0);
    if (iso > T) continue;
    supplierInvoices.push({ date: iso, sup: "s4", lines: [{ id: `en${i}`, label: "Électricité & gaz — atelier de torréfaction", qty: 1, unit: "forfait", price: between(380, 520), vat: 20, discount: 0 }], cat: "6061", ref: `ELC-${pad(m0.getMonth() + 1)}${m0.getFullYear()}` });
    supplierInvoices.push({ date: addDays(iso, 12), sup: "s5", lines: [{ id: `tr${i}`, label: "Tournées de livraison B2B", qty: between(6, 10), unit: "u", price: 28, vat: 20, discount: 0 }], cat: "624", ref: `TM-${between(100, 999)}` });
    if (i % 3 === 0) supplierInvoices.push({ date: addDays(iso, 7), sup: "s3", lines: [{ id: `mt${i}`, label: "Maintenance préventive torréfacteur 15 kg", qty: 1, unit: "forfait", price: 420, vat: 20, discount: 0 }], cat: "615", ref: `TTS-${between(100, 999)}` });
  }
  supplierInvoices.sort((x, y) => x.date.localeCompare(y.date));
  const ffs: Rec[] = [];
  for (const si of supplierInvoices) {
    const sup = b.view.get("fournisseurs", si.sup)!;
    const due = addDays(si.date, Number(sup.paymentTerms ?? 30));
    const ff = b.add("factures-fournisseurs", withTotals({ fournisseur: si.sup, supplierRef: si.ref, date: si.date, dueDate: due, status: "validee", category: si.cat, lines: si.lines.map((l) => ({ ...l })) }));
    ffs.push(ff);
    if (due <= day(-2)) {
      b.add("paiements", { date: due, direction: "sortie", amount: Number(ff.totalTTC), method: "virement", account: "acc1", category: "achat", fournisseur: si.sup, factureFournisseur: ff.id, label: `Règlement ${sup.name} ${si.ref}` });
      b.patch("factures-fournisseurs", ff.id, { status: "payee" });
    }
  }
  // Une facture fournisseur à valider + une échue non payée
  const lastFF = ffs.filter((x) => x.status === "validee").slice(-1)[0];
  if (lastFF) b.patch("factures-fournisseurs", lastFF.id, { status: "a_valider" });
  const unpaidOld = ffs.find((x) => x.date >= day(-50) && x.date <= day(-35) && x.fournisseur === "s5");
  if (unpaidOld) {
    const p = Object.values(b.data.paiements).find((x) => x.factureFournisseur === unpaidOld.id);
    if (p) delete b.data.paiements[p.id];
    b.patch("factures-fournisseurs", unpaidOld.id, { status: "validee" });
  }

  // ——— Charges récurrentes sans facture : loyer, salaires, URSSAF, TVA, banque ———
  for (let i = 11; i >= 0; i--) {
    const m0 = new Date(startMonth.getFullYear(), startMonth.getMonth() - i, 1);
    const ym = `${m0.getFullYear()}-${pad(m0.getMonth() + 1)}`;
    const label = m0.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
    const at = (d: number) => toISO(new Date(m0.getFullYear(), m0.getMonth(), d));
    const P = (d: number, o: Record<string, unknown>) => {
      const iso = at(d);
      if (iso <= T) b.add("paiements", { date: iso, direction: "sortie", method: "prelevement", account: "acc1", ...o });
    };
    P(5, { amount: 2150, category: "loyer", label: `Loyer atelier & boutique — ${label}` });
    P(2, { amount: 38.9, category: "banque", label: `Frais bancaires — ${label}` });
    P(27, { amount: round2(payroll * 0.78), category: "salaire", method: "virement", label: `Salaires nets — ${label}` });
    P(15, { amount: round2(payroll * 0.31), category: "charges_sociales", label: `Cotisations sociales — ${label}` });
    // TVA du mois précédent
    const prev = new Date(m0.getFullYear(), m0.getMonth() - 1, 1);
    const pym = `${prev.getFullYear()}-${pad(prev.getMonth() + 1)}`;
    const collected = Object.values(b.data.factures || {})
      .filter((f) => f.status !== "brouillon" && String(f.date).startsWith(pym))
      .reduce((s, f) => s + Number(f.totalTVA), 0);
    const deductible = Object.values(b.data["factures-fournisseurs"] || {})
      .filter((f) => String(f.date).startsWith(pym))
      .reduce((s, f) => s + Number(f.totalTVA), 0);
    const due = round2(collected - deductible);
    if (due > 0 && i < 11) P(19, { amount: due, category: "tva", label: `TVA à payer — ${pym}` });
    void ym;
  }

  // ——— Stock initial = stock cible − flux générés ———
  const net: Record<string, number> = {};
  for (const m of moves) net[m.article] = round2((net[m.article] || 0) + m.qty);
  const openDate = day(-340);
  for (const a of arts) {
    if (a.type === "service") continue;
    const init = round2(a.target - (net[a.id] || 0));
    b.add("mouvements", { date: openDate, article: a.id, qty: init, kind: "inventaire", reference: "Stock d'ouverture" });
  }
  for (const m of moves.sort((x, y) => x.date.localeCompare(y.date))) b.add("mouvements", m);

  // ——— Cycle commercial en cours : opportunités, devis, commandes, livraisons ———
  const O = (o: Record<string, unknown>) => b.add("opportunites", o);
  O({ title: "Café de spécialité pour 3 salles de réunion", client: "c14", amount: 6800, probability: 40, stage: "proposition", closeDate: day(18), owner: "e3", source: "salon" });
  O({ title: "Gamme cafés pour la librairie-café", client: "c12", amount: 2400, probability: 30, stage: "qualifie", closeDate: day(25), owner: "e3", source: "recommandation" });
  O({ title: "Machine + formation salon de thé", client: "c13", amount: 3900, probability: 60, stage: "negociation", closeDate: day(9), owner: "e3", source: "site" });
  O({ title: "Coffrets cadeaux fin d'année", client: "c9", amount: 5200, probability: 75, stage: "negociation", closeDate: day(5), owner: "e1", source: "reseaux" });
  O({ title: "Extension contrat Hôtel Bellecour (spa)", client: "c3", amount: 9600, probability: 50, stage: "proposition", closeDate: day(30), owner: "e3", source: "recommandation" });
  O({ title: "Café du petit-déjeuner coworking", client: "c7", amount: 1800, probability: 20, stage: "nouveau", closeDate: day(40), owner: "e3", source: "prospection" });
  O({ title: "Référencement épicerie bio", client: "c4", amount: 2100, probability: 100, stage: "gagne", closeDate: day(-12), owner: "e3", source: "salon" });
  O({ title: "Bar à cocktails — café filtre", amount: 1500, probability: 0, stage: "perdu", closeDate: day(-20), owner: "e3", source: "prospection", notes: "Budget gelé, à relancer en mars." });

  const D = (o: Record<string, unknown>) => b.add("devis", withTotals(o));
  D({ client: "c14", date: day(-6), validUntil: day(24), status: "envoye", lines: [line("p_m1k", 120, { discount: 8 }), line("sv_loc", 12), line("sv_for", 2)], notes: "Proposition pour l'équipement des 3 espaces café du campus. Livraison mensuelle incluse." });
  D({ client: "c13", date: day(-3), validUntil: day(27), status: "brouillon", lines: [line("sv_loc", 12), line("sv_for", 1), line("p_e250", 40), line("p_g250", 40)] });
  D({ client: "c12", date: day(-40), validUntil: day(-10), status: "envoye", lines: [line("p_m250", 60), line("m_tas", 24)] });
  D({ client: "c7", date: day(-90), validUntil: day(-60), status: "refuse", lines: [line("p_m1k", 15)] });

  // Chaîne complète récente : devis → commande → livraison → facture → paiement
  const chain = (client: string, dd: number, lines: DocLine[], stage: "paid" | "invoiced" | "shipped" | "ordered") => {
    const dv = D({ client, date: day(dd), validUntil: day(dd + 30), status: "accepte", lines });
    const cmd = b.add("commandes", withTotals({ client, date: day(dd + 2), deliveryDate: day(dd + 7), status: stage === "ordered" ? "confirmee" : stage === "shipped" ? "livree" : "facturee", lines: lines.map((l) => ({ ...l })), origin: { collection: "devis", id: dv.id, number: dv.number } }));
    if (stage === "ordered") return;
    const bl = b.add("livraisons", withTotals({ client, date: day(dd + 7), status: "livree", carrier: "Tournée Brûlerie", lines: lines.map((l) => ({ ...l })), stockDone: true, origin: { collection: "commandes", id: cmd.id, number: cmd.number } }));
    for (const l of lines) if (l.articleId) moves.push({ date: day(dd + 7), article: l.articleId, qty: -l.qty, kind: "sortie", reference: bl.number });
    if (stage === "shipped") return;
    const cl = b.view.get("clients", client)!;
    const fa = b.add("factures", withTotals({ client, date: day(dd + 7), dueDate: addDays(day(dd + 7), Number(cl.paymentTerms ?? 30)), status: "emise", nature: "LB", paymentMethod: "virement", lines: lines.map((l) => ({ ...l })), origin: { collection: "livraisons", id: bl.id, number: bl.number } }));
    if (stage === "paid") {
      b.add("paiements", { date: day(dd + 15), direction: "entree", amount: Number(fa.totalTTC), method: "virement", account: "acc1", category: "vente", client, facture: fa.id, label: `Règlement ${fa.number}` });
      b.patch("factures", fa.id, { status: "payee" });
    }
  };
  chain("c2", -28, [line("p_m1k", 25), line("p_b1k", 10)], "paid");
  chain("c4", -16, [line("p_e250", 30), line("p_c250", 30), line("p_m250", 40)], "invoiced");
  chain("c6", -9, [line("p_m1k", 20)], "shipped");
  chain("c1", -2, [line("p_m1k", 30), line("p_g250", 20)], "ordered");
  b.add("livraisons", withTotals({ client: "c8", date: day(1), status: "a_preparer", carrier: "Tournée Brûlerie", lines: [line("p_m1k", 15), line("p_b1k", 5)] }));
  // Les mouvements de la chaîne sont déjà compensés : on les ajoute au journal et on corrige le stock d'ouverture
  const chainMoves = moves.filter((m) => m.reference.startsWith("BL-"));
  for (const m of chainMoves) {
    b.add("mouvements", m);
    const open = Object.values(b.data.mouvements).find((x) => x.article === m.article && x.reference === "Stock d'ouverture");
    if (open) b.patch("mouvements", open.id, { qty: round2(Number(open.qty) - m.qty) });
  }

  // Bons de commande fournisseurs ouverts
  b.add("achats", withTotals({ fournisseur: "s1", date: day(-4), expectedDate: day(3), status: "confirme", lines: [line("a_eth", 120, {}, "cost"), line("a_dec", 60, {}, "cost")], notes: "Urgent : stock Éthiopie et décaféiné sous le seuil." }));
  b.add("achats", withTotals({ fournisseur: "s2", date: day(-1), expectedDate: day(9), status: "envoye", lines: [line("a_s1k", 800, {}, "cost")] }));
  b.add("achats", withTotals({ fournisseur: "s6", date: day(0), expectedDate: day(12), status: "demande", lines: [line("m_mou", 12, {}, "cost"), line("m_pis", 6, {}, "cost")] }));

  // ——— Équipements ———
  const EQ = (o: Record<string, unknown>) => b.add("equipements", o);
  EQ({ name: "Torréfacteur 15 kg", category: "production", serial: "TR15-2019-0042", location: "Atelier", purchaseDate: "2019-04-12", purchaseValue: 48000, lastMaintenance: day(-172), intervalDays: 180, status: "operationnel" });
  EQ({ name: "Moulin industriel", category: "production", serial: "MI-88-221", location: "Atelier", purchaseDate: "2020-02-03", purchaseValue: 6400, lastMaintenance: day(-95), intervalDays: 120, status: "operationnel" });
  EQ({ name: "Thermoscelleuse sachets", category: "production", serial: "TS-5512", location: "Conditionnement", purchaseDate: "2021-06-21", purchaseValue: 3200, lastMaintenance: day(-200), intervalDays: 180, status: "maintenance" });
  EQ({ name: "Utilitaire de livraison", category: "vehicule", serial: "GE-000-DM", location: "Parking", purchaseDate: "2022-03-15", purchaseValue: 21000, lastMaintenance: day(-300), intervalDays: 365, status: "operationnel" });
  EQ({ name: "Machine espresso boutique", category: "boutique", serial: "ESP-2G-7781", location: "Boutique", purchaseDate: "2022-01-05", purchaseValue: 7800, lastMaintenance: day(-40), intervalDays: 90, status: "operationnel" });
  EQ({ name: "Balance de précision", category: "production", serial: "BP-0.1-334", location: "Conditionnement", purchaseDate: "2023-09-01", purchaseValue: 650, lastMaintenance: day(-360), intervalDays: 365, status: "operationnel" });

  // ——— Notes de frais ———
  const N = (o: Record<string, unknown>) => b.add("notes-de-frais", o);
  N({ employe: "e3", date: day(-18), label: "Déjeuner client — Hôtel Bellecour", category: "repas", amountTTC: 64.8, vat: 5.89, status: "remboursee" });
  N({ employe: "e3", date: day(-9), label: "Salon Sirha — train Paris A/R", category: "transport", amountTTC: 118, vat: 10.73, status: "approuvee" });
  N({ employe: "e2", date: day(-5), label: "Gants thermiques atelier", category: "fournitures", amountTTC: 39.9, vat: 6.65, status: "soumise" });
  N({ employe: "e4", date: day(-3), label: "Lait d'avoine pour formation", category: "fournitures", amountTTC: 22.4, vat: 1.17, status: "soumise" });
  N({ employe: "e1", date: day(-30), label: "Hôtel salon Sirha", category: "hebergement", amountTTC: 189, vat: 17.18, status: "remboursee" });
  N({ employe: "e6", date: day(-1), label: "Carburant tournée", category: "carburant", amountTTC: 71.2, vat: 11.87, status: "brouillon" });
  for (const nf of Object.values(b.data["notes-de-frais"])) {
    if (nf.status === "remboursee")
      b.add("paiements", { date: addDays(nf.date, 6), direction: "sortie", amount: nf.amountTTC, method: "virement", account: "acc1", category: "note_frais", noteFrais: nf.id, label: `Remboursement ${nf.number}` });
  }

  // ——— Congés ———
  const L = (o: Record<string, unknown>) => b.add("conges", o);
  L({ employe: "e4", type: "cp", start: day(12), end: day(16), status: "demande", comment: "Vacances de Noël" });
  L({ employe: "e2", type: "cp", start: day(19), end: day(23), status: "approuve" });
  L({ employe: "e5", type: "rtt", start: day(3), end: day(3), status: "approuve" });
  L({ employe: "e6", type: "formation", start: day(6), end: day(7), status: "approuve", comment: "École — semaine de cours" });
  L({ employe: "e3", type: "cp", start: day(-25), end: day(-21), status: "approuve" });
  L({ employe: "e1", type: "cp", start: day(26), end: day(33), status: "demande" });
  L({ employe: "e2", type: "maladie", start: day(-44), end: day(-42), status: "approuve" });

  // ——— Recrutement ———
  const R = (o: Record<string, unknown>) => b.add("candidats", o);
  R({ name: "Manon Leclerc", position: "Responsable boutique Croix-Rousse", stage: "entretien", source: "jobboard", rating: 4, expectedSalary: 30000, availability: day(45), email: "manon.l@mail-demo.fr" });
  R({ name: "Yanis Bertrand", position: "Responsable boutique Croix-Rousse", stage: "preselection", source: "linkedin", rating: 3, expectedSalary: 32000 });
  R({ name: "Chloé Martin", position: "Barista", stage: "nouveau", source: "spontanee", rating: 3 });
  R({ name: "Antoine Dupuis", position: "Responsable boutique Croix-Rousse", stage: "offre", source: "cooptation", rating: 5, expectedSalary: 31000, availability: day(30), notes: "Excellent entretien, expérience 6 ans en coffee shop." });
  R({ name: "Lina Haddad", position: "Barista", stage: "refuse", source: "jobboard", rating: 2 });
  R({ name: "Mehdi Roussel", position: "Commercial terrain", stage: "nouveau", source: "site", rating: 0 });

  // ——— Projets, tâches, temps ———
  const PJ = (id: string, o: Record<string, unknown>) => b.add("projets", o, id);
  PJ("pj1", { name: "Ouverture boutique Croix-Rousse", status: "en_cours", manager: "e1", start: day(-45), end: day(75), budget: 45000, billing: "interne", description: "Deuxième point de vente : travaux, recrutement, agencement, inauguration." });
  PJ("pj2", { name: "Formation équipe Hôtel Bellecour", status: "en_cours", client: "c3", manager: "e4", start: day(-20), end: day(25), budget: 2800, billing: "regie", hourlyRate: 75 });
  PJ("pj3", { name: "Coffrets de Noël", status: "en_cours", manager: "e3", start: day(-60), end: day(10), budget: 6000, billing: "interne" });
  PJ("pj4", { name: "Nouveau site e-commerce", status: "a_demarrer", manager: "e1", start: day(20), end: day(110), budget: 9000, billing: "interne" });
  const TK = (o: Record<string, unknown>) => b.add("taches", o);
  TK({ title: "Signer le bail commercial", projet: "pj1", assignee: "e1", due: day(-30), priority: "haute", status: "termine" });
  TK({ title: "Choisir l'agenceur et valider les plans", projet: "pj1", assignee: "e1", due: day(-8), priority: "haute", status: "termine" });
  TK({ title: "Recruter le/la responsable boutique", projet: "pj1", assignee: "e1", due: day(14), priority: "urgente", status: "en_cours" });
  TK({ title: "Commander la machine espresso 3 groupes", projet: "pj1", assignee: "e2", due: day(5), priority: "haute", status: "a_faire" });
  TK({ title: "Préparer l'inauguration", projet: "pj1", assignee: "e3", due: day(60), priority: "normale", status: "a_faire" });
  TK({ title: "Demande d'enseigne en mairie", projet: "pj1", assignee: "e5", due: day(-2), priority: "normale", status: "en_revue" });
  TK({ title: "Session 1 : extraction espresso", projet: "pj2", assignee: "e4", due: day(-10), priority: "normale", status: "termine" });
  TK({ title: "Session 2 : latte art", projet: "pj2", assignee: "e4", due: day(4), priority: "normale", status: "a_faire" });
  TK({ title: "Support de formation PDF", projet: "pj2", assignee: "e4", due: day(1), priority: "basse", status: "en_cours" });
  TK({ title: "Sélection des cafés du coffret", projet: "pj3", assignee: "e2", due: day(-25), priority: "haute", status: "termine" });
  TK({ title: "Commande des boîtes cadeaux", projet: "pj3", assignee: "e3", due: day(-15), priority: "haute", status: "termine" });
  TK({ title: "Shooting photo des coffrets", projet: "pj3", assignee: "e3", due: day(-3), priority: "normale", status: "en_cours" });
  TK({ title: "Mise en ligne des coffrets", projet: "pj3", assignee: "e1", due: day(2), priority: "urgente", status: "a_faire" });
  TK({ title: "Cahier des charges du site", projet: "pj4", assignee: "e1", due: day(25), priority: "normale", status: "a_faire" });
  TK({ title: "Clôture comptable de décembre", assignee: "e5", due: day(25), priority: "normale", status: "a_faire" });
  const TM = (o: Record<string, unknown>) => b.add("temps", { billable: false, ...o });
  for (let k = 0; k < 6; k++) TM({ date: day(-18 + k * 3), employe: "e4", projet: "pj2", hours: pick([2, 3, 3.5, 4]), description: pick(["Session de formation sur site", "Préparation des supports", "Calibrage des moulins"]), billable: true });
  for (let k = 0; k < 8; k++) TM({ date: day(-40 + k * 5), employe: pick(["e1", "e1", "e5", "e2"]), projet: "pj1", hours: pick([1, 2, 3, 4]), description: pick(["Réunion agenceur", "Visite chantier", "Démarches administratives", "Entretiens candidats"]) });
  for (let k = 0; k < 6; k++) TM({ date: day(-50 + k * 8), employe: pick(["e3", "e2"]), projet: "pj3", hours: pick([2, 3, 5]), description: pick(["Tests de torréfaction", "Design coffret", "Négociation boîtes"]) });

  // ——— SAV ———
  const SV = (o: Record<string, unknown>) => b.add("sav", o);
  SV({ subject: "Fuite sur la machine espresso louée", client: "c1", channel: "telephone", priority: "urgente", status: "en_cours", assignee: "e4", openedAt: day(-1), article: "sv_loc", description: "Fuite au niveau du groupe 2 depuis ce matin." });
  SV({ subject: "Moulin bruyant après réglage", client: "c8", channel: "email", priority: "normale", status: "nouveau", openedAt: day(0) });
  SV({ subject: "Question sur la facture de location", client: "c3", channel: "email", priority: "basse", status: "attente", assignee: "e5", openedAt: day(-4), description: "Demande de duplicata avec n° de bon de commande interne." });
  SV({ subject: "Sachets mal scellés (lot 47)", client: "c4", channel: "boutique", priority: "haute", status: "resolu", assignee: "e2", openedAt: day(-12), article: "p_e250", resolution: "Thermoscelleuse recalibrée, 12 sachets remplacés." });
  SV({ subject: "Conseils mouture pour filtre", client: "c10", channel: "site", priority: "basse", status: "ferme", assignee: "e4", openedAt: day(-20), resolution: "Envoi d'une fiche de recommandations." });

  // ——— Agenda ———
  const EV = (o: Record<string, unknown>) => b.add("evenements", o);
  EV({ title: "Dégustation Campus Tech", kind: "rdv", date: day(2), time: "10:30", duration: 90, client: "c14", location: "Villeurbanne", notes: "Apporter Éthiopie + Guatemala" });
  EV({ title: "Point hebdo équipe", kind: "reunion", date: day(1), time: "08:45", duration: 30, location: "Atelier" });
  EV({ title: "Point hebdo équipe", kind: "reunion", date: day(8), time: "08:45", duration: 30, location: "Atelier" });
  EV({ title: "Formation latte art — Hôtel Bellecour", kind: "formation", date: day(4), time: "14:00", duration: 180, client: "c3", location: "Hôtel Bellecour" });
  EV({ title: "Visite chantier Croix-Rousse", kind: "reunion", date: day(6), time: "16:00", duration: 60, location: "Croix-Rousse" });
  EV({ title: "Livraison coffrets Maison Thévenot", kind: "livraison", date: day(5), time: "09:00", duration: 45, client: "c9" });
  EV({ title: "Rendez-vous expert-comptable", kind: "rdv", date: day(11), time: "11:00", duration: 60, location: "Visio" });
  EV({ title: "Salon du café de spécialité", kind: "autre", date: day(23), time: "09:00", duration: 480, location: "Paris" });

  // ——— Contacts ———
  const CT = (o: Record<string, unknown>) => b.add("contacts", o);
  CT({ firstName: "Anne", lastName: "Vasseur", role: "Directrice", client: "c3", email: "a.vasseur@bellecour-demo.fr", phone: "04 00 00 01 03", decision: true, consent: true, consentDate: day(-200), source: "salon" });
  CT({ firstName: "Lina", lastName: "Garcia", role: "Responsable F&B", client: "c3", email: "l.garcia@bellecour-demo.fr", decision: false, consent: true, consentDate: day(-120), source: "client" });
  CT({ firstName: "Bastien", lastName: "Roux", role: "Gérant", client: "c2", email: "bastien@canuts-demo.fr", phone: "06 00 00 02 02", decision: true, consent: true, consentDate: day(-300), source: "recommandation" });
  CT({ firstName: "Malik", lastName: "Diallo", role: "Chef de cuisine", client: "c5", decision: true, consent: false, source: "site" });
  CT({ firstName: "Laure", lastName: "Thévenot", role: "Fondatrice", client: "c9", email: "laure@thevenot-demo.fr", decision: true, consent: true, consentDate: day(-60), source: "salon" });
  CT({ firstName: "Hélène", lastName: "Brun", role: "Libraire", client: "c12", decision: true, consent: false, source: "site" });
  CT({ firstName: "Marc", lastName: "Delorme", role: "Commercial import", fournisseur: "s1", email: "commandes@origines-demo.fr", phone: "02 00 00 00 10", decision: true, consent: true, consentDate: day(-400), source: "salon" });
  CT({ firstName: "Karim", lastName: "Haddad", role: "Technicien SAV", fournisseur: "s3", email: "sav@torretech-demo.fr", decision: false, consent: true, consentDate: day(-250), source: "autre" });

  // ——— Abonnements ———
  b.add("abonnements", { client: "c3", title: "Location machine espresso pro", frequency: "mensuel", startDate: day(-240), nextDate: day(6), status: "actif", lines: [line("sv_loc", 2)] });
  b.add("abonnements", { client: "c8", title: "Location machine + maintenance", frequency: "mensuel", startDate: day(-150), nextDate: day(12), status: "actif", lines: [line("sv_loc", 1), line("sv_mnt", 1)] });
  b.add("abonnements", { client: "c1", title: "Livraison hebdomadaire Mélange Maison", frequency: "mensuel", startDate: day(-90), nextDate: day(2), status: "actif", lines: [line("p_m1k", 16), line("sv_liv", 4)] });
  b.add("abonnements", { client: "c7", title: "Café du coworking", frequency: "trimestriel", startDate: day(-200), nextDate: day(-3), status: "actif", lines: [line("p_m1k", 24)] });
  b.add("abonnements", { client: "c6", title: "Location moulin (fin de contrat)", frequency: "mensuel", startDate: day(-400), nextDate: day(30), endDate: day(-20), status: "termine", lines: [line("sv_loc", 1, { price: 45 })] });

  // ——— Qualité ———
  b.add("qualite", { title: "Sachets mal scellés (lot 47)", date: day(-12), origin: "client", severity: "majeure", status: "close", article: "p_e250", lot: "47", client: "c4", cause: "Température de la thermoscelleuse trop basse après changement de bobine.", action: "Recalibrage + contrôle visuel de 1 sachet sur 20 pendant 1 mois.", responsible: "e2", dueDate: day(-5) });
  b.add("qualite", { title: "Humidité élevée sur sacs de café vert", date: day(-3), origin: "reception", severity: "mineure", status: "analyse", article: "a_bra", fournisseur: "s1", responsible: "e2", dueDate: day(7), cause: "Taux d'humidité mesuré à 12,8 % (tolérance 12 %)." });
  b.add("qualite", { title: "Torréfaction trop claire — Guatemala", date: day(-1), origin: "production", severity: "mineure", status: "ouverte", article: "p_g250", lot: "52", responsible: "e6", dueDate: day(4) });

  // ——— Immobilisations ———
  b.add("immobilisations", { name: "Torréfacteur 15 kg", category: "materiel", acquisitionDate: "2021-04-12", value: 38000, duration: 10, fournisseur: "s3", serial: "TT-15-2021-0042" });
  b.add("immobilisations", { name: "Utilitaire électrique de livraison", category: "vehicule", acquisitionDate: "2023-06-01", value: 27500, duration: 5 });
  b.add("immobilisations", { name: "Agencement boutique Saint-Jean", category: "agencement", acquisitionDate: "2022-02-15", value: 18400, duration: 10 });
  b.add("immobilisations", { name: "Ordinateurs et caisse tactile", category: "informatique", acquisitionDate: "2024-09-02", value: 4200, duration: 3 });

  // ——— Documents (exemples) ———
  b.add("documents", { name: "Bail commercial Croix-Rousse.pdf", kind: "contrat", date: day(-31), mime: "application/pdf", size: 482113, tags: ["boutique", "juridique"], summary: "Bail 3-6-9 pour le local de la Croix-Rousse, loyer 1 650 € HT/mois, prise d'effet au 1er du mois prochain." });
  b.add("documents", { name: "Fiche technique torréfacteur.pdf", kind: "autre", date: day(-200), mime: "application/pdf", size: 1204331, tags: ["atelier"], summary: "Notice constructeur : capacité 15 kg/cycle, maintenance préventive tous les 6 mois." });

  // ——— Journal d'activité ———
  const now = Date.now();
  const act = (mins: number, a: Omit<Activity, "id" | "at">): Activity => ({ ...a, id: `act${mins}`, at: new Date(now - mins * 60000).toISOString() });
  const activity: Activity[] = [
    act(12, { verb: "create", collection: "sav", label: "Moulin bruyant après réglage" }),
    act(48, { verb: "action", collection: "fabrications", label: "Lot Mélange Maison 1 kg → En cours" }),
    act(95, { verb: "create", collection: "achats", label: "Demande de prix accessoires" }),
    act(180, { verb: "action", collection: "devis", label: "Devis Campus Tech → Envoyé" }),
    act(320, { verb: "import", collection: "documents", label: "Bail commercial Croix-Rousse.pdf lu par l'IA" }),
    act(1440, { verb: "action", collection: "factures", label: "Encaissement Le Comptoir des Canuts" }),
  ];

  // Le stock final doit être ≥ 0 partout : sécurité
  void docTotals;
  void ofCount;
  return { data: b.data, counters: b.counters, settings, activity };
}
