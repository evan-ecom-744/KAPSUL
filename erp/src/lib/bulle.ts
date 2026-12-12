"use client";
// Cerveau local de Bulle (quand l'IA n'est pas branchée) : réponses chiffrées, itinéraires,
// et remplissage du formulaire ouvert à partir d'une phrase.
import type { DBView, DocLine } from "./types";
import type { AiAction, FormContext } from "./ui";
import { computeKpis, lowStockArticles } from "./insights";
import { search } from "./search";
import { getCollection } from "./schema";
import { effectiveFields } from "./custom";
import { addDays, money, norm, parseNumber, todayISO, ym } from "./format";
import { inboxItems } from "./inbox";

export function localAnswer(q: string, view: DBView, form: FormContext | null): { reply: string; actions: AiAction[] } {
  const n = norm(q);
  // Remplissage du formulaire ouvert
  if (form && !/^(ou|comment|pourquoi|combien|quel|quelle|quels|qu)\b/.test(n)) {
    const fill = localFill(q, form, view);
    if (fill.fields.length || fill.lines.length) {
      const def = getCollection(form.collection)!;
      const parts = fill.fields.map((f) => `${effectiveFields(def).find((x) => x.key === f.key)?.label ?? f.key} : ${f.labelValue}`);
      if (fill.lines.length) parts.push(`${fill.lines.length} ligne(s) d'articles`);
      return {
        reply: `Je peux remplir ce formulaire avec : **${parts.join(" · ")}**. Vérifiez puis enregistrez.`,
        actions: [{ label: "Remplir le formulaire", type: "fill", collection: form.collection, fields: fill.fields.map(({ key, value }) => ({ key, value })), lines: fill.lines }],
      };
    }
  }
  const k = computeKpis(view);
  const parts: string[] = [];
  const actions: AiAction[] = [];
  const month = ym(todayISO());
  if (/(factur|chiffre|\bca\b|vendu|ventes)/.test(n)) parts.push(`Chiffre d'affaires facturé ce mois-ci : **${money(k.revenueMonth)} HT** (mois précédent : ${money(k.revenuePrevMonth)}).`);
  if (/(encaiss|recu|rentre)/.test(n)) {
    const s = view.list("paiements").filter((p) => p.direction === "entree" && ym(p.date || "") === month).reduce((a, p) => a + (Number(p.amount) || 0), 0);
    parts.push(`Encaissé ce mois-ci : **${money(s)}**.`);
  }
  if (/(retard|relanc|impaye|doit)/.test(n)) {
    parts.push(`${k.overdueCount} facture(s) en retard pour **${money(k.overdue)}** ; ${money(k.receivable)} restent à encaisser au total.`);
    actions.push({ label: "Voir les retards", type: "navigate", path: "/factures?statut=retard" });
  }
  if (/(stock|rupture|commander|reappro)/.test(n)) {
    const low = lowStockArticles(view);
    parts.push(low.length ? `Sous le seuil d'alerte : ${low.map((a) => a.name).join(", ")}.` : "Aucun article sous le seuil d'alerte.");
  }
  if (/(treso|banque|solde|cash|argent)/.test(n)) parts.push(`Trésorerie disponible : **${money(k.cash)}**. Dettes fournisseurs : ${money(k.payable)}.`);
  if (/(valider|a faire|faire aujourd|priorit|urgent)/.test(n)) {
    const items = inboxItems(view);
    parts.push(items.length ? `${items.length} élément(s) vous attendent, par exemple : ${items.slice(0, 3).map((i) => i.title).join(" ; ")}.` : "Rien à valider : tout est à jour.");
    actions.push({ label: "Ouvrir « À valider »", type: "highlight", path: "a-valider" });
  }
  if (/(visuel|graphique|power ?bi|camembert|histogramme)/.test(n)) {
    parts.push("Dans **Visuels**, choisissez un type de graphique puis glissez des champs : tout se met à jour en direct.");
    actions.push({ label: "Me montrer Visuels", type: "highlight", path: "visuels" });
  }
  if (/(couleur|theme|sombre|apparence)/.test(n)) {
    parts.push("Les couleurs se changent dans **Paramètres › Apparence** : sept thèmes, dont un mode sombre.");
    actions.push({ label: "Ouvrir l'apparence", type: "navigate", path: "/parametres?onglet=apparence" });
  }
  if (/(excel|export)/.test(n)) {
    parts.push("Chaque liste a un bouton **Excel** ; l'export complet (un onglet par module) est dans Paramètres › Données. Le clic droit propose aussi « Exporter en Excel ».");
    actions.push({ label: "Export complet", type: "navigate", path: "/parametres?onglet=donnees" });
  }
  if (/(securi|rgpd|loi|legal|prison|conform|audit)/.test(n)) {
    parts.push("La page **Conformité** vérifie les mentions légales, la numérotation des factures, le journal d'audit infalsifiable, le RGPD et vos sauvegardes.");
    actions.push({ label: "Ouvrir Conformité", type: "highlight", path: "conformite" });
  }
  if (/(deplac|studio|personnalis|bouger|champ)/.test(n)) parts.push("Cliquez sur **Studio** en haut à droite : vous pourrez déplacer les blocs du tableau de bord, et les champs des formulaires (glisser, masquer, renommer, ajouter).");
  const results = search(q, view, 4);
  for (const r of results.slice(0, 3 - Math.min(actions.length, 2))) actions.push({ label: r.label, type: "navigate", path: r.href });
  const reply = parts.length
    ? parts.join("\n")
    : results.length
      ? "Voici ce que j'ai trouvé :"
      : "Je n'ai rien trouvé. Essayez avec un nom de page (factures, stock…), de client ou d'article.";
  return { reply, actions: actions.slice(0, 4) };
}

interface FillOut {
  fields: { key: string; value: string; labelValue: string }[];
  lines: { label: string; qty: number; price: number; vat: number; article: string }[];
}

/** Remplit un formulaire à partir d'une phrase : noms de l'annuaire, listes, dates, montants, lignes. */
export function localFill(text: string, form: FormContext, view: DBView): FillOut {
  const def = getCollection(form.collection);
  const out: FillOut = { fields: [], lines: [] };
  if (!def) return out;
  const n = ` ${norm(text)} `;
  const fields = effectiveFields(def).filter((f) => !f.compute && !f.readonly && !f.hidden);
  const taken = new Set<string>();
  // Relations : le nom d'une fiche existante apparaît dans la phrase.
  for (const f of fields) {
    if (f.type !== "relation" || !f.relation) continue;
    const target = getCollection(f.relation);
    if (!target) continue;
    let best: { id: string; title: string; len: number } | null = null;
    for (const r of view.list(f.relation)) {
      const t = target.title(r, view);
      const nt = norm(t);
      if (nt.length >= 3 && n.includes(` ${nt}`) && (!best || nt.length > best.len)) best = { id: r.id, title: t, len: nt.length };
    }
    if (best && !taken.has(best.id)) {
      taken.add(best.id);
      out.fields.push({ key: f.key, value: best.title, labelValue: best.title });
    }
  }
  // Listes déroulantes
  for (const f of fields) {
    if (f.type !== "select" || !f.options || f.key === def.statusField) continue;
    const o = f.options.find((x) => norm(x.label).length >= 4 && n.includes(` ${norm(x.label)}`));
    if (o) out.fields.push({ key: f.key, value: String(o.value), labelValue: o.label });
  }
  // « libellé : valeur » (nom : …, ville : …, e-mail : …)
  const compact = (x: string) => norm(x).replace(/[^a-z0-9]/g, "");
  const SYN: Record<string, string[]> = {
    name: ["nom", "raisonsociale", "societe", "entreprise", "designation", "intitule", "titre"],
    email: ["mail", "courriel", "adressemail"],
    phone: ["tel", "telephone", "portable", "numero"],
    zip: ["cp", "codepostal"],
    city: ["ville", "commune"],
    address: ["adresse", "rue"],
    notes: ["note", "notes", "commentaire", "remarque"],
  };
  for (const seg of text.split(/[,;\n]/)) {
    const m = /^\s*([^:=]{1,40}?)\s*[:=]\s*(.+?)\s*$/.exec(seg);
    if (!m) continue;
    const k = compact(m[1]);
    if (!k) continue;
    const f =
      fields.find((x) => compact(x.label) === k || x.key.toLowerCase() === k) ||
      fields.find((x) => (SYN[x.key] || []).includes(k)) ||
      fields.find((x) => compact(x.label).startsWith(k) && k.length >= 3) ||
      fields.find((x) => compact(x.label.split(/[\s/(]/)[0]) === k);
    if (!f || out.fields.some((x) => x.key === f.key)) continue;
    const raw = m[2].trim();
    if (f.type === "select" && f.options) {
      const o = f.options.find((x) => norm(x.label) === norm(raw) || norm(String(x.value)) === norm(raw));
      if (o) out.fields.push({ key: f.key, value: String(o.value), labelValue: o.label });
      continue;
    }
    out.fields.push({ key: f.key, value: raw, labelValue: raw });
  }
  // E-mail et téléphone écrits tels quels
  const mail = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.exec(text);
  const mailField = fields.find((f) => f.type === "email");
  if (mail && mailField && !out.fields.some((x) => x.key === mailField.key)) out.fields.push({ key: mailField.key, value: mail[0], labelValue: mail[0] });
  const tel = /(?:\+33\s?|0)[1-9](?:[\s.-]?\d{2}){4}/.exec(text);
  const telField = fields.find((f) => f.type === "phone");
  if (tel && telField && !out.fields.some((x) => x.key === telField.key)) out.fields.push({ key: telField.key, value: tel[0], labelValue: tel[0] });
  // Dates
  const dateField = fields.find((f) => f.type === "date" && (f.key === def.dateField || f.key === "date"));
  if (dateField && !out.fields.some((x) => x.key === dateField.key)) {
    let d: string | null = null;
    if (/aujourd/.test(n)) d = todayISO();
    else if (/apres[- ]demain/.test(n)) d = addDays(todayISO(), 2);
    else if (/demain/.test(n)) d = addDays(todayISO(), 1);
    const dans = /dans (\d+) jours?/.exec(n);
    if (dans) d = addDays(todayISO(), Number(dans[1]));
    const fr = /(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/.exec(text);
    if (fr) {
      const y = fr[3] ? (fr[3].length === 2 ? `20${fr[3]}` : fr[3]) : todayISO().slice(0, 4);
      d = `${y}-${fr[2].padStart(2, "0")}-${fr[1].padStart(2, "0")}`;
    }
    if (d) out.fields.push({ key: dateField.key, value: d, labelValue: d.split("-").reverse().join("/") });
  }
  // Lignes d'articles : « 10 kg de Moka », « 3 x Filtre »
  if (fields.some((f) => f.type === "lines")) {
    for (const a of view.list("articles")) {
      const na = norm(a.name || "");
      if (na.length < 3) continue;
      const idx = n.indexOf(na);
      if (idx < 0) continue;
      const before = n.slice(Math.max(0, idx - 24), idx);
      const q = /(\d+(?:[.,]\d+)?)\s*(?:x|×|kg|g|l|u|unites?|pieces?|pcs|sacs?|boites?|cartons?|heures?|h)?\s*(?:de |d )?$/.exec(before);
      out.lines.push({ label: a.name, qty: q ? parseNumber(q[1]) || 1 : 1, price: 0, vat: Number(a.vat) || 20, article: a.name });
    }
  }
  // Montant isolé (« 250 € ») pour les fiches sans lignes
  const amountField = fields.find((f) => f.type === "money" && !out.fields.some((x) => x.key === f.key));
  const euros = /(\d+(?:[ .]\d{3})*(?:[.,]\d+)?)\s*(?:€|euros?)/.exec(text);
  if (amountField && euros && !out.lines.length) {
    const v = parseNumber(euros[1]);
    out.fields.push({ key: amountField.key, value: String(v), labelValue: money(v) });
  }
  return out;
}

/** Description du formulaire ouvert pour l'IA (clés, libellés, valeurs actuelles). */
export function describeForm(form: FormContext): string {
  const def = getCollection(form.collection);
  if (!def) return "";
  const fields = effectiveFields(def).filter((f) => !f.compute && !f.readonly && !f.hidden);
  const vals = fields
    .map((f) => {
      const v = form.values[f.key];
      if (f.type === "lines") return `lines=${((v as DocLine[]) || []).length} ligne(s)`;
      return `${f.key} « ${f.label} »=${v === undefined || v === null || v === "" ? "(vide)" : JSON.stringify(v).slice(0, 80)}`;
    })
    .join(" ; ");
  return `${form.collection} (${form.isNew ? "nouvelle fiche" : "fiche existante"}) — ${vals}`;
}
