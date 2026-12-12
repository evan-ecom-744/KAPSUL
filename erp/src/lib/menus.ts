"use client";
// Menus contextuels (clic droit) : raccourcis sur les fiches, les pages du menu et le fond de l'application.
import type { ActionCtx, CollectionDef, DocLine, Rec } from "./types";
import { getCollection, newRecordLabel } from "./schema";
import { db, useDB } from "./store";
import { useUI, type MenuItem } from "./ui";
import { STATION_MAP } from "./lines";
import { canWrite, moduleOfCollection, lockNow } from "./security";
import { isFiscalLocked } from "./chain";
import { exportCollection } from "./excel";
import { newLine } from "./calc";
import { todayISO } from "./format";
import { recordTitle } from "./coerce";

const copy = (text: string) => {
  void navigator.clipboard?.writeText(text).then(
    () => useUI.getState().toast("Copié dans le presse-papiers", "success"),
    () => useUI.getState().toast("Copie impossible", "warning"),
  );
};

export function toggleFavorite(href: string, label: string, icon?: string) {
  const s = useDB.getState();
  const favs = s.prefs.favorites;
  const on = favs.some((f) => f.href === href);
  s.setPrefs({ favorites: on ? favs.filter((f) => f.href !== href) : [...favs, { href, label, icon }].slice(-12) });
  useUI.getState().toast(on ? "Retiré des favoris" : "Ajouté aux favoris", "success");
}

export function isFavorite(href: string) {
  return useDB.getState().prefs.favorites.some((f) => f.href === href);
}

/** Duplique une fiche (sans numéro, ni liens, ni statut final). */
export function duplicateRecord(def: CollectionDef, rec: Rec): Rec {
  const c: Record<string, unknown> = { ...rec };
  for (const k of ["id", "createdAt", "updatedAt", "number", "origin", "stockDone", "reminders", "lastReminder", "billed", "sourceDoc", "einvoiceStatus"]) delete c[k];
  if (def.statusField) {
    const f = def.fields.find((x) => x.key === def.statusField);
    c[def.statusField] = typeof f?.default === "function" ? (f.default as () => unknown)() : f?.default;
  }
  if (c.lines) c.lines = (c.lines as DocLine[]).map((l) => newLine({ ...l }));
  if (def.dateField) c[def.dateField] = todayISO();
  return db.create(def.key, c);
}

export function recordMenu(def: CollectionDef, rec: Rec, ctx: ActionCtx): MenuItem[] {
  const view = db.view();
  const write = canWrite(moduleOfCollection(def.key));
  const href = `/${def.key}/${rec.id}`;
  const title = def.title(rec, view);
  const actions = (def.actions || []).filter((a) => !a.when || a.when(rec, view));
  const fiscal = def.key === "factures" || def.key === "avoirs" || def.key === "tickets-caisse" || def.key === "clotures";
  const items: MenuItem[] = [
    { label: "Ouvrir", icon: "arrow-right", hint: "Entrée", run: () => ctx.navigate(href) },
    { label: "Aperçu rapide", icon: "panel-right", hint: "Espace", run: () => useUI.getState().setPeek({ coll: def.key, id: rec.id, x: 0, y: 0 }) },
    { label: "Ouvrir dans un nouvel onglet", icon: "external", run: () => window.open(href, "_blank") },
  ];
  if (actions.length && write)
    items.push({
      label: "Actions",
      icon: "zap",
      children: actions.map((a) => ({
        label: a.label,
        icon: a.icon,
        danger: a.danger,
        run: () => void a.run(rec, ctx),
      })),
    });
  // Liens vers les documents reliés
  const links: MenuItem[] = [];
  for (const f of def.fields) {
    if (f.type !== "relation" || !f.relation || !rec[f.key]) continue;
    const target = getCollection(f.relation);
    const r = view.get(f.relation, rec[f.key]);
    if (!target || !r) continue;
    links.push({ label: `${f.label} : ${recordTitle(f.relation, r, view)}`, icon: target.icon, run: () => ctx.navigate(`/${f.relation}/${r.id}`) });
  }
  for (const rel of def.related || []) {
    const n = view.list(rel.collection).filter((x) => x[rel.field] === rec.id).length;
    if (n) links.push({ label: `${rel.label} (${n})`, icon: getCollection(rel.collection)?.icon, run: () => ctx.navigate(`/${rel.collection}?${rel.field}=${rec.id}`) });
  }
  const origin = rec.origin as { collection?: string; id?: string; number?: string } | undefined;
  if (origin?.collection && origin.id) links.unshift({ label: `Origine : ${origin.number || getCollection(origin.collection)?.singular}`, icon: "link", run: () => ctx.navigate(`/${origin.collection}/${origin.id}`) });
  if (links.length) items.push({ label: "Aller à…", icon: "link", children: links.slice(0, 12) });
  items.push({ separator: true, label: "" });
  if (write && !def.noCreate)
    items.push({
      label: "Dupliquer",
      icon: "copy",
      run: () => {
        const r = duplicateRecord(def, rec);
        ctx.toast(`Copie créée${r.number ? ` : ${r.number}` : ""}`, "success");
        ctx.navigate(`/${def.key}/${r.id}`);
      },
    });
  if (def.document?.printable) items.push({ label: "Imprimer / PDF", icon: "printer", run: () => window.open(`/imprimer/${def.key}/${rec.id}`, "_blank") });
  items.push({ label: "Exporter en Excel", icon: "file-spreadsheet", run: () => void exportCollection(def, [rec], view) });
  items.push({
    label: "Copier",
    icon: "clipboard-copy",
    children: [
      ...(rec.number ? [{ label: `Le numéro (${rec.number})`, run: () => copy(String(rec.number)) }] : []),
      { label: "Le nom", run: () => copy(title) },
      { label: "Le lien", run: () => copy(`${window.location.origin}${href}`) },
      ...(rec.email ? [{ label: `L'e-mail (${rec.email})`, run: () => copy(String(rec.email)) }] : []),
      ...(rec.iban ? [{ label: "L'IBAN", run: () => copy(String(rec.iban)) }] : []),
    ],
  });
  items.push({ label: isFavorite(href) ? "Retirer des favoris" : "Épingler dans les favoris", icon: isFavorite(href) ? "pin-off" : "pin", run: () => toggleFavorite(href, title, def.icon) });
  items.push({ label: "Demander à Bulle", icon: "sparkles", run: () => useUI.getState().openAssistant(`Que dois-je faire pour ${def.singular} « ${title} » ?`) });
  if (write) {
    const locked = fiscal && (isFiscalLocked(def.key, rec) || !!rec.number);
    items.push({ separator: true, label: "" });
    items.push({
      label: locked ? "Suppression interdite (document fiscal)" : "Supprimer",
      icon: locked ? "lock" : "trash",
      danger: !locked,
      disabled: locked,
      run: async () => {
        if (!(await ctx.confirm(`Supprimer définitivement « ${title} » ?`))) return;
        if (db.remove(def.key, rec.id)) ctx.toast("Fiche supprimée", "success");
      },
    });
  }
  return items;
}

export function stationMenu(key: string, navigate: (p: string) => void): MenuItem[] {
  const st = STATION_MAP[key];
  if (!st) return [];
  const def = st.collection ? getCollection(st.collection) : undefined;
  const items: MenuItem[] = [
    { label: "Ouvrir", icon: "arrow-right", run: () => navigate(st.href) },
    { label: "Ouvrir dans un nouvel onglet", icon: "external", run: () => window.open(st.href, "_blank") },
  ];
  if (def && !def.noCreate && canWrite(def.line)) items.push({ label: newRecordLabel(def), icon: "plus", hint: "N", run: () => navigate(`/${def.key}/nouveau`) });
  if (def) {
    items.push({ label: "Exporter en Excel", icon: "file-spreadsheet", run: () => void exportCollection(def, db.list(def.key), db.view()) });
    if (def.statusField && (def.key === "factures" || def.key === "factures-fournisseurs"))
      items.push({ label: "Voir les retards", icon: "alarm", run: () => navigate(`/${def.key}?statut=retard`) });
  }
  items.push({ label: isFavorite(st.href) ? "Retirer des favoris" : "Épingler dans les favoris", icon: isFavorite(st.href) ? "pin-off" : "pin", run: () => toggleFavorite(st.href, st.label, st.icon) });
  items.push({ label: "Créer un visuel avec ces données", icon: "pie-chart", disabled: !def, run: () => navigate(`/visuels?table=${def?.key}`) });
  return items;
}

/** Menu du fond de l'application : raccourcis généraux. */
export function backgroundMenu(navigate: (p: string) => void): MenuItem[] {
  const ui = useUI.getState();
  const quick = ["factures", "devis", "clients", "achats", "articles", "notes-de-frais", "taches", "evenements"]
    .map((k) => getCollection(k))
    .filter((d): d is CollectionDef => !!d && canWrite(d.line))
    .map<MenuItem>((d) => ({ label: newRecordLabel(d), icon: d.icon, run: () => navigate(`/${d.key}/nouveau`) }));
  const items: MenuItem[] = [
    { label: "Rechercher…", icon: "search", hint: "Ctrl K", run: () => ui.openCmd() },
    { label: "Demander à Bulle", icon: "sparkles", hint: "Ctrl J", run: () => ui.openAssistant() },
  ];
  if (quick.length) items.push({ label: "Créer", icon: "plus", children: quick });
  items.push(
    { separator: true, label: "" },
    { label: "Accueil", icon: "home", hint: "G puis A", run: () => navigate("/") },
    { label: "À valider", icon: "check-check", run: () => navigate("/a-valider") },
    { label: "Déposer un document", icon: "upload", run: () => navigate("/depot") },
    { label: "Visuels", icon: "pie-chart", run: () => navigate("/visuels") },
    { separator: true, label: "" },
    { label: ui.studio ? "Quitter le mode Studio" : "Mode Studio (personnaliser)", icon: "move", run: () => ui.setStudio(!ui.studio) },
    { label: "Page précédente", icon: "arrow-left", hint: "Alt ←", run: () => window.history.back() },
    { label: "Verrouiller l'écran", icon: "lock", disabled: !useDB.getState().users.some((u) => !!u.pinHash), run: () => void lockNow() },
    { label: "Paramètres", icon: "settings", run: () => navigate("/parametres") },
  );
  return items;
}
