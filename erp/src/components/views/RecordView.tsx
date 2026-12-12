"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { CollectionDef, DocLine, FieldDef, FieldType, Rec } from "@/lib/types";
import { displayStatus, getCollection, newRecordLabel } from "@/lib/schema";
import { db, useDB, useRecord, useView } from "@/lib/store";
import { useActionCtx, useUI } from "@/lib/ui";
import { LINE_MAP } from "@/lib/lines";
import { docTotals } from "@/lib/calc";
import { addDays, fdate, money, timeAgo } from "@/lib/format";
import { coerceFields, coerceLines, coerceValue, recordTitle } from "@/lib/coerce";
import { takePrefill } from "@/lib/ai-client";
import { deleteFile } from "@/lib/files";
import { journeyFor } from "@/lib/journey";
import { addCustomField, effectiveFields, isHiddenInForm, removeCustomField, resetLayout, updateLayout } from "@/lib/custom";
import { backlinks } from "@/lib/links";
import { duplicateRecord, isFavorite, recordMenu, toggleFavorite } from "@/lib/menus";
import { exportCollection } from "@/lib/excel";
import { canWrite } from "@/lib/security";
import { isFiscalLocked, FISCAL_MUTABLE } from "@/lib/chain";
import { Badge, Card, Empty, PageHead, StatusBadge, lineStyle } from "../bits";
import { FieldBlock } from "../fields/FieldInput";
import { FieldValue } from "../fields/FieldValue";
import LineBar from "../LineBar";
import { DocumentFilePanel, SourceDocLink } from "../DocumentFile";
import Icon from "../Icon";

function initialDraft(def: CollectionDef, params: URLSearchParams, settingsVat: number): { draft: Record<string, unknown>; note: string | null; unresolved: string[] } {
  const view = db.view();
  const d: Record<string, unknown> = {};
  for (const f of def.fields) {
    if (f.compute) continue;
    if (f.default !== undefined) d[f.key] = typeof f.default === "function" ? (f.default as () => unknown)() : f.default;
  }
  // Pré-remplissage par l'URL (?client=…, ?article=…)
  params.forEach((v, k) => {
    const f = def.fields.find((x) => x.key === k);
    if (f && !f.compute) {
      const val = coerceValue(f, v, view);
      if (val !== undefined) d[k] = val;
    }
  });
  const lineField = def.fields.find((f) => f.type === "lines");
  const art = params.get("article");
  if (art && lineField && def.document) d.lines = coerceLines([{ articleId: art, qty: 1 }], view, def.document.priceSource, settingsVat);
  let note: string | null = null;
  const unresolved: string[] = [];
  if (params.get("ia")) {
    const p = takePrefill(def.key);
    if (p) {
      const { data, unresolved: un } = coerceFields(def.key, p.fields, view);
      Object.assign(d, data);
      if (p.lines?.length && lineField) d.lines = coerceLines(p.lines, view, def.document?.priceSource || "salePrice", settingsVat);
      note = "Pré-rempli par Bulle : vérifiez puis enregistrez.";
      for (const u of un) unresolved.push(`${def.fields.find((f) => f.key === u.key)?.label ?? u.key} : « ${String(u.value)} »`);
    }
  }
  applyPartnerTerms(def, d, view);
  return { draft: d, note, unresolved };
}

/** Échéance calculée selon le délai de paiement du client / fournisseur. */
function applyPartnerTerms(def: CollectionDef, d: Record<string, unknown>, view = db.view()) {
  if (!def.document || def.document.dueField !== "dueDate") return;
  const partner = view.get(def.document.partner === "client" ? "clients" : "fournisseurs", d[def.document.partnerField] as string);
  const terms = Number(partner?.paymentTerms ?? useDB.getState().settings.invoice.paymentTermsDays);
  if (d.date && !isNaN(terms)) d.dueDate = addDays(String(d.date), terms);
}

const NEW_FIELD_TYPES: { value: FieldType; label: string }[] = [
  { value: "text", label: "Texte court" },
  { value: "textarea", label: "Texte long" },
  { value: "number", label: "Nombre" },
  { value: "money", label: "Montant (€)" },
  { value: "date", label: "Date" },
  { value: "boolean", label: "Case à cocher" },
  { value: "select", label: "Liste de choix" },
  { value: "email", label: "E-mail" },
  { value: "phone", label: "Téléphone" },
  { value: "url", label: "Lien web" },
  { value: "rating", label: "Note (étoiles)" },
];

export default function RecordView({ def, id }: { def: CollectionDef; id?: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const view = useView();
  const ctx = useActionCtx();
  const settings = useDB((s) => s.settings);
  const activity = useDB((s) => s.activity);
  const custom = useDB((s) => s.custom);
  const studio = useUI((s) => s.studio);
  const fill = useUI((s) => s.fill);
  const rec = useRecord(def.key, id);
  const isNew = !id;
  const write = canWrite(def.line);
  const defaultVat = settings.invoice.vatExempt ? 0 : settings.invoice.defaultVat;
  const [init] = useState(() => (isNew ? initialDraft(def, params, defaultVat) : { draft: {}, note: null, unresolved: [] as string[] }));
  const [draft, setDraft] = useState<Record<string, unknown>>(() => (isNew ? init.draft : { ...(rec || {}) }));
  const [dirty, setDirty] = useState(isNew);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [filled, setFilled] = useState<Set<string>>(new Set());
  const [dragKey, setDragKey] = useState<string | null>(null);
  const line = LINE_MAP[def.line];
  const locked = !isNew && !!rec && isFiscalLocked(def.key, rec);
  const readOnly = !write;
  const fields = useMemo(() => effectiveFields(def, custom), [def, custom]);

  // Synchronise avec la base quand une action modifie la fiche
  useEffect(() => {
    if (!isNew && rec && !dirty) setDraft({ ...rec });
  }, [rec, dirty, isNew]);

  // Contexte du formulaire pour Bulle
  useEffect(() => {
    useUI.getState().setForm({ collection: def.key, isNew, values: draft });
  }, [def.key, isNew, draft]);
  useEffect(() => () => useUI.getState().setForm(null), []);

  // Remplissage demandé par Bulle
  useEffect(() => {
    if (!fill || fill.collection !== def.key) return;
    const v = db.view();
    const { data } = coerceFields(def.key, fill.fields, v);
    const allowed = Object.fromEntries(Object.entries(data).filter(([k]) => !locked || FISCAL_MUTABLE.has(k)));
    const next: Record<string, unknown> = { ...draft, ...allowed };
    const keys = new Set(Object.keys(allowed));
    if (fill.lines?.length && def.fields.some((f) => f.type === "lines") && !locked) {
      const add = coerceLines(fill.lines, v, def.document?.priceSource || "salePrice", defaultVat);
      next.lines = [...(((draft.lines as DocLine[]) || []).filter((l) => l.label || l.articleId)), ...add];
      keys.add("lines");
    }
    applyPartnerTerms(def, next, v);
    setDraft(next);
    setDirty(true);
    setFilled(keys);
    useUI.getState().clearFill();
    const t = setTimeout(() => setFilled(new Set()), 2600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fill]);

  // Ctrl S : enregistrer
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (dirty && !readOnly) save();
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  const set = (key: string, v: unknown) => {
    setDraft((d) => {
      const next = { ...d, [key]: v };
      if (def.document && (key === def.document.partnerField || key === "date")) applyPartnerTerms(def, next);
      return next;
    });
    setDirty(true);
  };

  const visible = (f: FieldDef) => !f.hidden && !f.compute && (!f.createOnly || isNew) && (!f.showIf || f.showIf(draft)) && (studio || !isHiddenInForm(def.key, f.key, custom));
  const sections = useMemo(() => {
    const map = new Map<string, FieldDef[]>();
    for (const f of fields) {
      if (!visible(f) || f.type === "lines" || f.type === "components") continue;
      const s = f.section || "Informations";
      if (!map.has(s)) map.set(s, []);
      map.get(s)!.push(f);
    }
    return [...map.entries()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fields, draft, isNew, studio, custom]);
  const linesField = fields.find((f) => (f.type === "lines" || f.type === "components") && visible(f));
  const missing = fields.filter((f) => f.required && visible(f) && !isHiddenInForm(def.key, f.key, custom) && (draft[f.key] === undefined || draft[f.key] === "" || draft[f.key] === null));

  if (!isNew && !rec) {
    return (
      <Empty
        line={def.line}
        title="Cette fiche n'existe plus"
        text="Elle a peut-être été supprimée."
        action={
          <Link href={`/${def.key}`} className="btn">
            Retour à la liste
          </Link>
        }
      />
    );
  }

  function save(): Rec | undefined {
    setTried(true);
    if (readOnly) {
      ctx.toast("Votre rôle ne permet pas de modifier cette fiche.", "warning");
      return undefined;
    }
    if (missing.length) {
      ctx.toast(`Complétez : ${missing.map((f) => f.label).join(", ")}`, "warning");
      return undefined;
    }
    if (isNew) {
      const r = db.create(def.key, draft);
      ctx.toast(`${def.singular[0].toUpperCase()}${def.singular.slice(1)} ${r.number || ""} enregistré${def.feminine ? "e" : ""}`, "success");
      router.replace(`/${def.key}/${r.id}`);
      return r;
    }
    const r = db.update(def.key, id!, draft);
    setDirty(false);
    ctx.toast("Modifications enregistrées", "success");
    return r;
  }

  const runAction = async (key: string) => {
    const a = def.actions?.find((x) => x.key === key);
    if (!a || busy) return;
    let r = rec!;
    if (dirty) {
      const saved = save();
      if (!saved) return;
      r = saved;
    }
    setBusy(true);
    try {
      await a.run(r, ctx);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!(await ctx.confirm(`Supprimer définitivement « ${def.title(rec!, view)} » ?`))) return;
    if (!db.remove(def.key, id!)) return;
    if (def.key === "documents") void deleteFile(id!);
    ctx.toast("Fiche supprimée", "success");
    router.push(`/${def.key}`);
  };

  // ——— Studio : réorganiser les champs ———
  const allKeys = fields.map((f) => f.key);
  const dropOn = (target: string) => {
    if (!dragKey || dragKey === target) return;
    const order = allKeys.filter((k) => k !== dragKey);
    order.splice(order.indexOf(target), 0, dragKey);
    const targetSection = fields.find((f) => f.key === target)?.section;
    updateLayout(def.key, (l) => ({ ...l, order, sections: { ...(l.sections || {}), [dragKey]: targetSection || "Informations" } }));
    setDragKey(null);
  };
  const studioField = (f: FieldDef) => {
    const hidden = isHiddenInForm(def.key, f.key, custom);
    const isCustom = f.key.startsWith("x_");
    return (
      <div className="studio-tools">
        <span className="grip" title="Glisser pour déplacer">
          <Icon name="grip-h" size={14} />
        </span>
        <button
          title="Renommer"
          onClick={async () => {
            const v = await ctx.prompt({ title: "Renommer le champ", fields: [{ key: "label", label: "Nouveau libellé", type: "text", required: true, span: 6 }], values: { label: f.label } });
            if (v?.label) updateLayout(def.key, (l) => ({ ...l, labels: { ...(l.labels || {}), [f.key]: String(v.label) } }));
          }}
        >
          <Icon name="type" size={13} />
        </button>
        <button title="Largeur" onClick={() => updateLayout(def.key, (l) => ({ ...l, spans: { ...(l.spans || {}), [f.key]: ({ 2: 3, 3: 4, 4: 6, 6: 2 } as const)[(f.span || 3) as 2 | 3 | 4 | 6] } }))}>
          <Icon name="expand" size={13} />
        </button>
        {!f.required && (
          <button title={hidden ? "Afficher" : "Masquer"} onClick={() => updateLayout(def.key, (l) => ({ ...l, hidden: hidden ? (l.hidden || []).filter((k) => k !== f.key) : [...(l.hidden || []), f.key] }))}>
            <Icon name={hidden ? "eye" : "eye-off"} size={13} />
          </button>
        )}
        {isCustom && (
          <button title="Supprimer ce champ" onClick={() => removeCustomField(def.key, f.key)}>
            <Icon name="trash" size={13} />
          </button>
        )}
      </div>
    );
  };
  const addField = async () => {
    const v = await ctx.prompt({
      title: "Ajouter un champ",
      description: `Le champ apparaîtra sur toutes les fiches « ${def.label} », dans les listes (Colonnes), les exports Excel et les Visuels.`,
      fields: [
        { key: "label", label: "Nom du champ", type: "text", required: true, span: 6 },
        { key: "type", label: "Type", type: "select", options: NEW_FIELD_TYPES, default: "text", span: 3 },
        { key: "section", label: "Rubrique", type: "text", span: 3, help: "Laissez vide pour « Champs personnalisés »" },
        { key: "options", label: "Choix (liste)", type: "text", span: 6, help: "Pour une liste : séparez les choix par des virgules", showIf: (d) => d.type === "select" },
      ],
      values: { type: "text" },
      submitLabel: "Ajouter",
    });
    if (!v?.label) return;
    const type = (v.type as FieldType) || "text";
    const options = type === "select" ? String(v.options || "").split(",").map((x) => x.trim()).filter(Boolean).map((x) => ({ value: x, label: x })) : undefined;
    addCustomField(def.key, { label: String(v.label), type, options, section: v.section ? String(v.section) : undefined });
    ctx.toast("Champ ajouté", "success");
  };

  const current = (isNew ? draft : { ...rec, ...draft }) as Rec;
  const status = !isNew && rec ? displayStatus(def, rec, view) : undefined;
  const actions = !isNew && rec && write ? (def.actions || []).filter((a) => !a.when || a.when(rec, view)) : [];
  const computed = !isNew && rec ? def.fields.filter((f) => f.compute).map((f) => ({ f, v: f.compute!(rec, view) })).filter((x) => x.v !== null && x.v !== undefined && x.v !== "") : [];
  const indicators = def.document ? computed.filter((c) => !["totalHT", "totalTVA", "totalTTC"].includes(c.f.key)) : computed;
  const journey = !isNew && rec ? journeyFor(def.key, rec, view) : null;
  const totals = def.document ? docTotals(current.lines as DocLine[]) : null;
  const recActivity = !isNew ? activity.filter((a) => a.recordId === id).slice(0, 6) : [];
  const fiscal = ["factures", "avoirs", "tickets-caisse", "clotures"].includes(def.key);
  const deletable = !isNew && write && !(fiscal && (rec?.number || locked));
  const origin = current.origin as { collection: string; id: string; number?: string } | undefined;
  const title = isNew ? newRecordLabel(def) : def.title(current, view);
  const links = !isNew && rec ? backlinks(def.key, rec, view) : [];
  const href = `/${def.key}/${id}`;
  const reste = computed.find((c) => c.f.key === "reste");

  return (
    <div style={lineStyle(def.line)}>
      <PageHead
        line={def.line}
        big={false}
        eyebrow={
          <Link href={`/${def.key}`} className="row gap-4" style={{ color: "inherit" }}>
            <Icon name="chevron-left" size={13} /> {line.name} · {def.label}
          </Link>
        }
        title={
          <span className="row wrap" style={{ gap: 14 }}>
            {title}
            {status && <StatusBadge opt={status} />}
            {locked && (
              <span className="badge tone-accent no-dot" title="Document émis : verrouillé">
                <Icon name="lock" size={12} /> Scellé
              </span>
            )}
          </span>
        }
        subtitle={isNew ? def.description : def.subtitle?.(current, view) || undefined}
        actions={
          <>
            {studio && (
              <>
                <button className="btn" onClick={() => void addField()}>
                  <Icon name="plus" size={15} /> Ajouter un champ
                </button>
                <button className="btn btn-ghost" onClick={() => resetLayout(def.key)} title="Revenir à la disposition d'origine">
                  <Icon name="rotate-cw" size={15} /> Réinitialiser
                </button>
              </>
            )}
            {!isNew && !studio && (
              <>
                {def.document?.printable && (
                  <Link href={`/imprimer/${def.key}/${id}`} className="btn" target="_blank">
                    <Icon name="printer" size={15} /> Imprimer / PDF
                  </Link>
                )}
                {!def.noCreate && write && (
                  <button
                    className="btn"
                    onClick={() => {
                      const r = duplicateRecord(def, rec!);
                      ctx.toast(`Copie créée${r.number ? ` : ${r.number}` : ""}`, "success");
                      router.push(`/${def.key}/${r.id}`);
                    }}
                  >
                    <Icon name="copy" size={15} /> Dupliquer
                  </button>
                )}
                <button className="btn btn-icon" title={isFavorite(href) ? "Retirer des favoris" : "Épingler dans les favoris"} onClick={() => toggleFavorite(href, title, def.icon)}>
                  <Icon name={isFavorite(href) ? "pin-off" : "pin"} size={15} />
                </button>
                <button className="btn btn-icon" title="Plus d'actions" onClick={(e) => useUI.getState().openMenu(e.clientX - 220, e.clientY + 14, recordMenu(def, rec!, ctx), title)}>
                  <Icon name="more-v" size={15} />
                </button>
              </>
            )}
          </>
        }
      />
      <LineBar line={def.line} here={def.key} />

      {links.length > 0 && (
        <div className="smart-row">
          {links.map((l) => (
            <Link key={l.key} href={l.href} className="smart-btn" style={lineStyle(l.line)}>
              <Icon name={l.icon} size={16} />
              <span>
                <b>{l.count}</b> {l.label}
                {l.total !== undefined && l.total > 0 && <small>{money(l.total, { round: true })}</small>}
              </span>
            </Link>
          ))}
        </div>
      )}

      {init.note && (
        <div className="notice ai">
          <span className="drop-orb small" />
          <span className="grow">
            <strong>{init.note}</strong>
            {init.unresolved.length > 0 && <div className="muted small">Non reconnu : {init.unresolved.join(" · ")}</div>}
          </span>
        </div>
      )}
      {locked && (
        <div className="notice sealed">
          <Icon name="lock" size={18} />
          <span className="grow">
            <strong>Document émis et scellé.</strong> Une facture émise ne se modifie pas et ne se supprime pas (art. 289 du CGI) : son contenu est verrouillé et son empreinte enregistrée. Pour corriger une erreur, émettez un avoir.
          </span>
        </div>
      )}
      {readOnly && !isNew && (
        <div className="notice">
          <Icon name="eye" size={18} />
          <span className="grow">Consultation seule : votre rôle ne permet pas de modifier ce module.</span>
        </div>
      )}

      <div className="record-layout">
        <div className="col gap-16">
          <Card className={studio ? "studio-card" : ""}>
            <fieldset className="form-fieldset" disabled={readOnly || (locked && !studio)}>
              {sections.map(([name, fs]) => (
                <div key={name} className="form-section">
                  <div className="section-title">{name}</div>
                  <div className="form-grid">
                    {fs.map((f) => (
                      <div
                        key={f.key}
                        className={`field-wrap span-${f.span || 3} ${filled.has(f.key) ? "filled" : ""} ${studio ? "studio-field" : ""} ${isHiddenInForm(def.key, f.key, custom) ? "is-hidden" : ""} ${dragKey === f.key ? "dragging" : ""}`}
                        draggable={studio}
                        onDragStart={() => setDragKey(f.key)}
                        onDragEnd={() => setDragKey(null)}
                        onDragOver={(e) => studio && e.preventDefault()}
                        onDrop={() => dropOn(f.key)}
                      >
                        {studio && studioField(f)}
                        <FieldBlock field={{ ...f, span: 6 }} value={draft[f.key]} onChange={(v) => set(f.key, v)} record={draft} error={tried && missing.includes(f)} priceSource={def.document?.priceSource} />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </fieldset>
          </Card>
          {linesField && (
            <Card title={linesField.label} icon={linesField.type === "components" ? "list-tree" : "list-plus"} className={filled.has("lines") ? "filled" : ""}>
              <fieldset className="form-fieldset" disabled={readOnly || locked}>
                <FieldBlock field={linesField} value={draft[linesField.key]} onChange={(v) => set(linesField.key, v)} record={current} priceSource={def.document?.priceSource} />
              </fieldset>
            </Card>
          )}
          {dirty && !readOnly && (
            <div className="save-bar">
              <Icon name="pencil" size={15} />
              <span className="grow small">{isNew ? `${newRecordLabel(def)} — pas encore enregistré${def.feminine ? "e" : ""}` : "Modifications non enregistrées"} · Ctrl S</span>
              {!isNew && (
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setDraft({ ...(rec || {}) });
                    setDirty(false);
                  }}
                >
                  Annuler
                </button>
              )}
              {isNew && (
                <button className="btn btn-ghost btn-sm" onClick={() => router.back()}>
                  Abandonner
                </button>
              )}
              <button className="btn btn-sm btn-white" onClick={() => save()}>
                <Icon name="save" size={14} /> Enregistrer
              </button>
            </div>
          )}
        </div>

        <aside className="record-side">
          {totals && totals.ttc > 0 && (
            <div className="total-card">
              <div className="small strong upper" style={{ opacity: 0.85 }}>
                Total TTC
              </div>
              <div className="total-big">{money(totals.ttc)}</div>
              <div className="small" style={{ opacity: 0.85 }}>
                {money(totals.ht)} HT · TVA {money(totals.tva)}
              </div>
              {def.document?.dueField && current[def.document.dueField] && (
                <div className="mt-8 small">
                  {def.document.dueLabel} : <strong>{fdate(current[def.document.dueField])}</strong>
                </div>
              )}
              {reste && Number(reste.v) > 0 && (
                <div className="mt-8">
                  <Badge tone="warning">Reste à payer {money(reste.v)}</Badge>
                </div>
              )}
            </div>
          )}

          {actions.length > 0 && (
            <Card title="Prochaines étapes" icon="route">
              <div className="actions-list">
                {actions.map((a) => (
                  <button key={a.key} className={`btn ${a.primary ? "btn-primary" : ""} ${a.danger ? "btn-danger" : ""}`} onClick={() => void runAction(a.key)} disabled={busy}>
                    <Icon name={a.icon} size={15} /> {a.label}
                  </button>
                ))}
              </div>
            </Card>
          )}

          {journey && (
            <Card title="Parcours du document" icon="route">
              <div className="journey-track">
                {journey.map((s) => {
                  const done = s.docs.length > 0;
                  return (
                    <div key={s.collection} className={`jt-stop ${s.current ? "current done" : done ? "done" : ""}`}>
                      <span className="jt-dot" />
                      <span className="grow">
                        <div className="strong" style={{ fontSize: 12.5 }}>
                          {s.label}
                        </div>
                        <div className="small">
                          {s.docs.length === 0 && <span className="faint">—</span>}
                          {s.docs.slice(0, 3).map((d, k) => (
                            <span key={d.id}>
                              {k > 0 && ", "}
                              <Link href={`/${s.collection}/${d.id}`}>{s.collection === "paiements" ? money(d.amount) : d.number || recordTitle(s.collection, d, view)}</Link>
                            </span>
                          ))}
                          {s.docs.length > 3 && ` +${s.docs.length - 3}`}
                        </div>
                      </span>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          {indicators.length > 0 && (
            <Card title="Indicateurs" icon="gauge">
              <dl className="kv">
                {indicators.map(({ f, v }) => (
                  <div key={f.key} style={{ display: "contents" }}>
                    <dt>{f.label}</dt>
                    <dd>
                      <FieldValue f={f} v={v} view={view} />
                    </dd>
                  </div>
                ))}
              </dl>
            </Card>
          )}

          {!isNew &&
            def.related?.map((rel) => {
              const relDef = getCollection(rel.collection);
              if (!relDef) return null;
              const items = view.list(rel.collection).filter((r) => r[rel.field] === id);
              const sorted = relDef.dateField ? [...items].sort((a, b) => String(b[relDef.dateField!] || "").localeCompare(String(a[relDef.dateField!] || ""))) : items;
              if (!items.length && (relDef.noCreate || !canWrite(relDef.line))) return null;
              return (
                <Card
                  key={rel.collection + rel.field}
                  title={`${rel.label} (${items.length})`}
                  icon={relDef.icon}
                  actions={
                    !relDef.noCreate &&
                    canWrite(relDef.line) && (
                      <Link href={`/${rel.collection}/nouveau?${rel.field}=${id}`} className="btn btn-ghost btn-icon btn-sm" title={newRecordLabel(relDef)}>
                        <Icon name="plus" size={14} />
                      </Link>
                    )
                  }
                >
                  {items.length === 0 ? (
                    <p className="muted small">Aucun pour l&apos;instant.</p>
                  ) : (
                    <div className="col gap-4">
                      {sorted.slice(0, 5).map((r) => (
                        <Link
                          key={r.id}
                          href={`/${rel.collection}/${r.id}`}
                          className="rel-row"
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            useUI.getState().openMenu(e.clientX, e.clientY, recordMenu(relDef, r, ctx), relDef.title(r, view));
                          }}
                        >
                          <span className="ellipsis grow">{relDef.title(r, view)}</span>
                          {relDef.amountField && <span className="num muted small">{money(r[relDef.amountField], { round: true })}</span>}
                          {relDef.statusField && <StatusBadge opt={displayStatus(relDef, r, view)} />}
                        </Link>
                      ))}
                      {items.length > 5 && (
                        <Link href={`/${rel.collection}?${rel.field}=${id}`} className="small strong" style={{ marginTop: 6 }}>
                          Voir les {items.length} →
                        </Link>
                      )}
                    </div>
                  )}
                </Card>
              );
            })}

          {!isNew && rec && def.key === "documents" && <DocumentFilePanel rec={rec} />}

          {!isNew && (
            <Card title="Historique" icon="history">
              <div className="col gap-6 small">
                {typeof rec?.sourceDoc === "string" && <SourceDocLink docId={rec.sourceDoc} />}
                {origin?.id && (
                  <div>
                    Créé depuis{" "}
                    <Link className="strong" href={`/${origin.collection}/${origin.id}`}>
                      {origin.number || getCollection(origin.collection)?.singular}
                    </Link>
                  </div>
                )}
                {recActivity.map((a) => (
                  <div key={a.id} className="row between">
                    <span className="ellipsis">{a.verb === "create" ? "Création" : a.verb === "import" ? "Import" : a.verb === "action" ? a.label.split("→").pop()?.trim() : "Modification"}</span>
                    <span className="faint">{timeAgo(a.at)}</span>
                  </div>
                ))}
                <div className="faint">
                  Créé {timeAgo(rec!.createdAt)} · modifié {timeAgo(rec!.updatedAt)}
                </div>
                <div className="row wrap gap-6 mt-8">
                  <button className="btn btn-sm" onClick={() => void exportCollection(def, [rec!], view)}>
                    <Icon name="file-spreadsheet" size={13} /> Excel
                  </button>
                  <Link className="btn btn-sm" href={`/conformite?onglet=journal&fiche=${id}`}>
                    <Icon name="fingerprint" size={13} /> Journal d&apos;audit
                  </Link>
                  {deletable && (
                    <button className="btn btn-danger btn-sm" onClick={() => void remove()}>
                      <Icon name="trash" size={13} /> Supprimer
                    </button>
                  )}
                </div>
                {fiscal && <div className="faint mt-8">Document comptable : non supprimable (utilisez un avoir ou l&apos;annulation).</div>}
              </div>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}
