"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { CollectionDef, DocLine, FieldDef, Rec } from "@/lib/types";
import { displayStatus, getCollection, newRecordLabel } from "@/lib/schema";
import { db, useDB, useRecord, useView } from "@/lib/store";
import { useActionCtx, useUI } from "@/lib/ui";
import { LINE_MAP } from "@/lib/lines";
import { docTotals, newLine } from "@/lib/calc";
import { addDays, fdate, money, timeAgo, todayISO } from "@/lib/format";
import { coerceFields, coerceLines, coerceValue, recordTitle } from "@/lib/coerce";
import { takePrefill } from "@/lib/ai-client";
import { deleteFile } from "@/lib/files";
import { journeyFor } from "@/lib/journey";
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
  if (art && lineField && def.document) {
    d.lines = coerceLines([{ articleId: art, qty: 1 }], view, def.document.priceSource, settingsVat);
  }
  let note: string | null = null;
  const unresolved: string[] = [];
  if (params.get("ia")) {
    const p = takePrefill(def.key);
    if (p) {
      const { data, unresolved: un } = coerceFields(def.key, p.fields, view);
      Object.assign(d, data);
      if (p.lines?.length && lineField) d.lines = coerceLines(p.lines, view, def.document?.priceSource || "salePrice", settingsVat);
      note = "Pré-rempli par l'Aiguilleur : vérifiez puis enregistrez.";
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

export default function RecordView({ def, id }: { def: CollectionDef; id?: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const view = useView();
  const ctx = useActionCtx();
  const settings = useDB((s) => s.settings);
  const activity = useDB((s) => s.activity);
  const rec = useRecord(def.key, id);
  const isNew = !id;
  const defaultVat = settings.invoice.vatExempt ? 0 : settings.invoice.defaultVat;
  const [init] = useState(() => (isNew ? initialDraft(def, params, defaultVat) : { draft: {}, note: null, unresolved: [] as string[] }));
  const [draft, setDraft] = useState<Record<string, unknown>>(() => (isNew ? init.draft : { ...(rec || {}) }));
  const [dirty, setDirty] = useState(isNew);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const line = LINE_MAP[def.line];

  // Synchronise avec la base quand une action modifie la fiche
  useEffect(() => {
    if (!isNew && rec && !dirty) setDraft({ ...rec });
  }, [rec, dirty, isNew]);

  const set = (key: string, v: unknown) => {
    setDraft((d) => {
      const next = { ...d, [key]: v };
      if (def.document && (key === def.document.partnerField || key === "date")) applyPartnerTerms(def, next);
      return next;
    });
    setDirty(true);
  };

  const visible = (f: FieldDef) => !f.hidden && !f.compute && (!f.createOnly || isNew) && (!f.showIf || f.showIf(draft));
  const sections = useMemo(() => {
    const map = new Map<string, FieldDef[]>();
    for (const f of def.fields) {
      if (!visible(f) || f.type === "lines" || f.type === "components") continue;
      const s = f.section || "Informations";
      if (!map.has(s)) map.set(s, []);
      map.get(s)!.push(f);
    }
    return [...map.entries()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [def, draft, isNew]);
  const linesField = def.fields.find((f) => (f.type === "lines" || f.type === "components") && visible(f));
  const missing = def.fields.filter((f) => f.required && visible(f) && (draft[f.key] === undefined || draft[f.key] === "" || draft[f.key] === null));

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

  const save = (): Rec | undefined => {
    setTried(true);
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
  };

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
    db.remove(def.key, id!);
    if (def.key === "documents") void deleteFile(id!);
    ctx.toast("Fiche supprimée", "success");
    router.push(`/${def.key}`);
  };

  const duplicate = () => {
    const copy: Record<string, unknown> = { ...rec };
    for (const k of ["id", "createdAt", "updatedAt", "number", "origin", "stockDone", "reminders", "lastReminder", "billed", "sourceDoc"]) delete copy[k];
    if (def.statusField) {
      const f = def.fields.find((x) => x.key === def.statusField);
      copy[def.statusField] = typeof f?.default === "function" ? (f.default as () => unknown)() : f?.default;
    }
    if (copy.lines) copy.lines = (copy.lines as DocLine[]).map((l) => newLine({ ...l }));
    if (def.dateField) copy[def.dateField] = todayISO();
    applyPartnerTerms(def, copy);
    const r = db.create(def.key, copy);
    ctx.toast(`Copie créée${r.number ? ` : ${r.number}` : ""}`, "success");
    router.push(`/${def.key}/${r.id}`);
  };

  const current = (isNew ? draft : { ...rec, ...draft }) as Rec;
  const status = !isNew && rec ? displayStatus(def, rec, view) : undefined;
  const actions = !isNew && rec ? (def.actions || []).filter((a) => !a.when || a.when(rec, view)) : [];
  const computed = !isNew && rec ? def.fields.filter((f) => f.compute).map((f) => ({ f, v: f.compute!(rec, view) })).filter((x) => x.v !== null && x.v !== undefined && x.v !== "") : [];
  const indicators = def.document ? computed.filter((c) => !["totalHT", "totalTVA", "totalTTC"].includes(c.f.key)) : computed;
  const journey = !isNew && rec ? journeyFor(def.key, rec, view) : null;
  const totals = def.document ? docTotals(current.lines as DocLine[]) : null;
  const recActivity = !isNew ? activity.filter((a) => a.recordId === id).slice(0, 6) : [];
  const deletable = !isNew && !(def.key === "factures" || def.key === "avoirs" || def.key === "tickets-caisse") ;
  const origin = current.origin as { collection: string; id: string; number?: string } | undefined;
  const title = isNew ? newRecordLabel(def) : def.title(current, view);

  return (
    <div style={lineStyle(def.line)}>
      <PageHead
        line={def.line}
        big={false}
        eyebrow={
          <>
            <Link href={`/${def.key}`} className="row gap-4" style={{ color: "inherit" }}>
              <Icon name="chevron-left" size={13} /> Ligne {line.code} · {def.label}
            </Link>
          </>
        }
        title={
          <span className="row wrap" style={{ gap: 14 }}>
            {title}
            {status && <StatusBadge opt={status} />}
          </span>
        }
        subtitle={isNew ? def.description : def.subtitle?.(current, view) || undefined}
        actions={
          !isNew && (
            <>
              {def.document?.printable && (
                <Link href={`/imprimer/${def.key}/${id}`} className="btn" target="_blank">
                  <Icon name="printer" size={15} /> Imprimer / PDF
                </Link>
              )}
              {!def.noCreate && (
                <button className="btn" onClick={duplicate}>
                  <Icon name="copy" size={15} /> Dupliquer
                </button>
              )}
            </>
          )
        }
      />
      <LineBar line={def.line} here={def.key} />

      {init.note && (
        <div className="card ink row" style={{ padding: "12px 16px", marginBottom: 16, gap: 12 }}>
          <span className="ai-orb light" style={{ width: 26, height: 26 }} />
          <span className="grow">
            <strong>{init.note}</strong>
            {init.unresolved.length > 0 && <div className="muted small">Non reconnu : {init.unresolved.join(" · ")}</div>}
          </span>
        </div>
      )}

      <div className="record-layout">
        <div className="col gap-16">
          <Card>
            {sections.map(([name, fields]) => (
              <div key={name} className="form-section">
                <div className="section-title">{name}</div>
                <div className="form-grid">
                  {fields.map((f) => (
                    <FieldBlock key={f.key} field={f} value={draft[f.key]} onChange={(v) => set(f.key, v)} record={draft} error={tried && missing.includes(f)} priceSource={def.document?.priceSource} />
                  ))}
                </div>
              </div>
            ))}
          </Card>
          {linesField && (
            <Card title={linesField.label} icon={linesField.type === "components" ? "list-tree" : "list-plus"}>
              <FieldBlock field={linesField} value={draft[linesField.key]} onChange={(v) => set(linesField.key, v)} record={current} priceSource={def.document?.priceSource} />
            </Card>
          )}
          {dirty && (
            <div className="save-bar">
              <Icon name="pencil" size={15} />
              <span className="grow small">{isNew ? `${newRecordLabel(def)} — pas encore enregistré${def.feminine ? "e" : ""}` : "Modifications non enregistrées"}</span>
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
              <button className="btn btn-sm" style={{ background: "var(--lc)", color: "var(--lc-ink)" }} onClick={() => save()}>
                <Icon name="save" size={14} /> Enregistrer
              </button>
            </div>
          )}
        </div>

        <aside className="record-side">
          {totals && totals.ttc > 0 && (
            <div className="card ink" style={{ padding: "16px 18px" }}>
              <div className="muted small strong upper">Total TTC</div>
              <div style={{ fontSize: 32, fontWeight: 650, letterSpacing: "-0.03em", marginTop: 4 }}>{money(totals.ttc)}</div>
              <div className="muted small">
                {money(totals.ht)} HT · TVA {money(totals.tva)}
              </div>
              {def.document?.dueField && current[def.document.dueField] && (
                <div className="mt-8 small">
                  {def.document.dueLabel} : <strong>{fdate(current[def.document.dueField])}</strong>
                </div>
              )}
              {computed.find((c) => c.f.key === "reste") && Number(computed.find((c) => c.f.key === "reste")!.v) > 0 && (
                <div className="mt-8">
                  <Badge tone="warning">Reste à payer {money(computed.find((c) => c.f.key === "reste")!.v)}</Badge>
                </div>
              )}
            </div>
          )}

          {actions.length > 0 && (
            <Card title="Prochaines étapes" icon="route">
              <div className="actions-list">
                {actions.map((a) => (
                  <button key={a.key} className={`btn ${a.primary ? "btn-line" : ""} ${a.danger ? "btn-danger" : ""}`} onClick={() => void runAction(a.key)} disabled={busy}>
                    <Icon name={a.icon} size={15} /> {a.label}
                  </button>
                ))}
              </div>
            </Card>
          )}

          {journey && (
            <Card title="Trajet du document" icon="train">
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
                  <FragmentKV key={f.key} label={f.label}>
                    <FieldValue f={f} v={v} view={view} />
                  </FragmentKV>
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
              if (!items.length && relDef.noCreate) return null;
              return (
                <Card
                  key={rel.collection + rel.field}
                  title={`${rel.label} (${items.length})`}
                  icon={relDef.icon}
                  actions={
                    !relDef.noCreate && (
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
                        <Link key={r.id} href={`/${rel.collection}/${r.id}`} className="row between" style={{ padding: "5px 0", borderBottom: "1px solid var(--hair-2)", fontSize: 13 }}>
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
            <Card title="Historique" icon="clock">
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
                <div className="faint">Créé {timeAgo(rec!.createdAt)} · modifié {timeAgo(rec!.updatedAt)}</div>
                {deletable ? (
                  <button className="btn btn-danger btn-sm mt-8" style={{ alignSelf: "flex-start" }} onClick={() => void remove()}>
                    <Icon name="trash" size={13} /> Supprimer
                  </button>
                ) : (
                  <div className="faint mt-8">Document comptable : non supprimable (utilisez un avoir ou l&apos;annulation).</div>
                )}
              </div>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}

function FragmentKV({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}
