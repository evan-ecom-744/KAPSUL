"use client";
// Visuels : l'atelier de rapports façon Power BI — glisser des champs, choisir un graphique,
// filtrer en cliquant, déplacer et redimensionner les visuels, épingler à l'accueil, exporter en Excel.
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { Agg, VisualFilter, VisualReport, VisualSpec, VisualType } from "@/lib/types";
import { useDB, useView } from "@/lib/store";
import { useUI } from "@/lib/ui";
import { AGG_LABELS, evaluate, newVisual, PALETTES, parseVisual, placeVisual, TEMPLATES, VISUAL_TYPES, vtable, vtables, type Cross, type VField } from "@/lib/visuals";
import { deleteReport, newReport, pinVisual, saveReport } from "@/lib/reports";
import { downloadWorkbook, type SheetSpec } from "@/lib/excel";
import { PERIOD_OPTIONS } from "@/lib/periods";
import { uid } from "@/lib/format";
import { PageHead } from "@/components/bits";
import VisualView from "@/components/visuels/VisualView";
import Icon from "@/components/Icon";

const ROW = 42;

type Pane = "creer" | "format" | "filtres";
type Drag = { id: string; mode: "move" | "size"; sx: number; sy: number; ox: number; oy: number; ow: number; oh: number };

export default function VisuelsPage() {
  const router = useRouter();
  const params = useSearchParams();
  const reports = useDB((s) => s.reports);
  const custom = useDB((s) => s.custom);
  const view = useView();
  const [reportId, setReportId] = useState<string | null>(null);
  const [pageId, setPageId] = useState<string | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const [crosses, setCrosses] = useState<(Cross & { from: string })[]>([]);
  const [pane, setPane] = useState<Pane>("creer");
  const [edit, setEdit] = useState(true);
  const [describe, setDescribe] = useState("");
  const [fieldQ, setFieldQ] = useState("");
  const [drag, setDrag] = useState<Drag | null>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);

  const report = reports.find((r) => r.id === reportId) || reports[0];
  const page = report?.pages.find((p) => p.id === pageId) || report?.pages[0];
  const sel = page?.visuals.find((v) => v.id === selId);
  const tables = useMemo(() => vtables(custom), [custom]);

  // Arrivée depuis un menu « Créer un visuel avec ces données »
  useEffect(() => {
    const t = params.get("table");
    if (!t || !vtable(t, custom)) return;
    const base = report || newReport("Mon rapport");
    const v = placeVisual(base.pages[0].visuals, newVisual("column", t, { title: `${vtable(t, custom)!.label}`, category: vtable(t, custom)!.fields.find((f) => f.key.endsWith("@mois"))?.key || vtable(t, custom)!.fields.find((f) => f.kind === "cat")?.key, values: [{ field: "__count", agg: "sum" }] }));
    saveReport({ ...base, pages: base.pages.map((p, i) => (i === 0 ? { ...p, visuals: [...p.visuals, v] } : p)) });
    setReportId(base.id);
    setSelId(v.id);
    router.replace("/visuels");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const update = (fn: (r: VisualReport) => VisualReport) => report && saveReport(fn(report));
  const updatePage = (fn: (vs: VisualSpec[]) => VisualSpec[]) => update((r) => ({ ...r, pages: r.pages.map((p) => (p.id === page?.id ? { ...p, visuals: fn(p.visuals) } : p)) }));
  const updateVisual = (id: string, patch: Partial<VisualSpec>) => updatePage((vs) => vs.map((v) => (v.id === id ? { ...v, ...patch } : v)));
  const removeVisual = (id: string) => {
    updatePage((vs) => vs.filter((v) => v.id !== id));
    setCrosses((c) => c.filter((x) => x.from !== id));
    if (selId === id) setSelId(null);
  };
  const addVisual = (v: VisualSpec) => {
    if (!report || !page) {
      const r = newReport("Mon rapport", [placeVisual([], v)]);
      saveReport(r);
      setReportId(r.id);
      setSelId(v.id);
      return;
    }
    const placed = placeVisual(page.visuals, v);
    updatePage((vs) => [...vs, placed]);
    setSelId(placed.id);
    setTimeout(() => document.getElementById(`vz-${placed.id}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 60);
  };

  // Déplacement / redimensionnement à la grille (12 colonnes)
  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const cw = (canvasRef.current?.clientWidth || 1200) / 12;
      const dx = Math.round((e.clientX - drag.sx) / cw),
        dy = Math.round((e.clientY - drag.sy) / ROW);
      if (drag.mode === "move") setGhost({ x: Math.max(0, Math.min(12 - drag.ow, drag.ox + dx)), y: Math.max(0, drag.oy + dy), w: drag.ow, h: drag.oh });
      else setGhost({ x: drag.ox, y: drag.oy, w: Math.max(2, Math.min(12 - drag.ox, drag.ow + dx)), h: Math.max(2, drag.oh + dy) });
    };
    const up = () => {
      if (ghost) updateVisual(drag.id, ghost);
      setDrag(null);
      setGhost(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag, ghost]);

  const startDrag = (e: React.PointerEvent, v: VisualSpec, mode: Drag["mode"]) => {
    if (!edit) return;
    e.preventDefault();
    e.stopPropagation();
    setSelId(v.id);
    setDrag({ id: v.id, mode, sx: e.clientX, sy: e.clientY, ox: v.x, oy: v.y, ow: v.w, oh: v.h });
    setGhost({ x: v.x, y: v.y, w: v.w, h: v.h });
  };

  const exportVisuals = async (vs: VisualSpec[]) => {
    const sheets: SheetSpec[] = vs
      .filter((v) => v.type !== "text")
      .map((v) => {
        const res = evaluate(v, view, crosses.filter((c) => c.from !== v.id), custom);
        const t = vtable(v.table, custom);
        return {
          name: v.title || "Visuel",
          head: [t?.fields.find((f) => f.key === v.category)?.label || "Catégorie", ...res.series.map((s) => s.name)],
          rows: res.cats.map((c, i) => [c.label, ...res.series.map((s) => Math.round(s.values[i] * 100) / 100)]),
          formats: [undefined, ...res.series.map((_, i) => (res.money[i] ?? res.money[0] ? '#,##0.00 "€"' : "#,##0.##"))],
        };
      });
    if (sheets.length) await downloadWorkbook(`visuels-${(report?.name || "rapport").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, sheets);
  };

  const visualMenu = (e: React.MouseEvent, v: VisualSpec) => {
    e.preventDefault();
    e.stopPropagation();
    useUI.getState().openMenu(
      e.clientX,
      e.clientY,
      [
        { label: "Modifier", icon: "pencil", run: () => (setEdit(true), setSelId(v.id), setPane("creer")) },
        { label: "Changer de type", icon: "bar-chart-3", children: VISUAL_TYPES.map((t) => ({ label: t.label, icon: t.icon, run: () => updateVisual(v.id, { type: t.type }) })) },
        { label: "Dupliquer", icon: "copy", run: () => addVisual({ ...v, id: uid(), title: `${v.title} (copie)` }) },
        { label: "Épingler à l'accueil", icon: "pin", run: () => useUI.getState().toast(pinVisual(report!.id, v.id) ? "Épinglé sur le tableau de bord" : "Déjà épinglé", "success") },
        { label: "Exporter les données (Excel)", icon: "file-spreadsheet", run: () => void exportVisuals([v]) },
        { label: "Plein écran", icon: "maximize", run: () => document.getElementById(`vz-${v.id}`)?.requestFullscreen?.() },
        { separator: true, label: "" },
        { label: "Supprimer", icon: "trash", danger: true, run: () => removeVisual(v.id) },
      ],
      v.title,
    );
  };

  // ——— Sans rapport : écran d'accueil ———
  if (!report) {
    return (
      <div>
        <PageHead eyebrow="Analyse" title="Visuels" subtitle="Créez vos propres graphiques et tableaux de bord, comme dans Power BI : glissez des champs, cliquez pour filtrer, épinglez sur l'accueil." />
        <div className="pbi-start">
          <div className="card pbi-describe">
            <Icon name="sparkles" size={20} />
            <form
              className="grow row"
              onSubmit={(e) => {
                e.preventDefault();
                const v = parseVisual(describe || "CA par mois", custom);
                if (v) addVisual(v);
              }}
            >
              <input className="input grow" placeholder="Décrivez un visuel : « CA par mois », « dépenses par fournisseur en barres », « top 5 articles »…" value={describe} onChange={(e) => setDescribe(e.target.value)} />
              <button className="btn btn-primary" type="submit">
                Créer
              </button>
            </form>
          </div>
          <h3 className="section-title mt-24">Partir d&apos;un modèle</h3>
          <div className="grid-3">
            {TEMPLATES.map((t) => (
              <button
                key={t.key}
                className="card tpl-card"
                onClick={() => {
                  const r = newReport(t.label, t.build());
                  saveReport(r);
                  setReportId(r.id);
                }}
              >
                <span className="tpl-ic">
                  <Icon name={t.icon} size={20} />
                </span>
                <b>{t.label}</b>
                <span className="muted small">{t.description}</span>
              </button>
            ))}
            <button
              className="card tpl-card dashed"
              onClick={() => {
                const r = newReport("Mon rapport");
                saveReport(r);
                setReportId(r.id);
              }}
            >
              <span className="tpl-ic">
                <Icon name="plus" size={20} />
              </span>
              <b>Rapport vierge</b>
              <span className="muted small">Commencez de zéro</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const rows = Math.max(16, ...(page?.visuals.map((v) => v.y + v.h + 2) || [0]), ghost ? ghost.y + ghost.h + 2 : 0);
  const table = sel ? vtable(sel.table, custom) : undefined;
  const fieldOf = (k?: string) => table?.fields.find((f) => f.key === k);
  const fields = (table?.fields || []).filter((f) => !fieldQ || f.label.toLowerCase().includes(fieldQ.toLowerCase()));
  const groups = [...new Set(fields.map((f) => f.group))];

  const addField = (f: VField, well?: "category" | "legend" | "values") => {
    if (!sel) return;
    const target = well || (f.kind === "num" ? "values" : !sel.category ? "category" : "legend");
    if (target === "values") updateVisual(sel.id, { values: [...sel.values.filter((v) => v.field !== f.key), { field: f.key, agg: f.key === "__count" ? "sum" : "sum" }] });
    else updateVisual(sel.id, { [target]: f.key, ...(target === "category" && f.key.includes("@") ? { sort: "label" } : {}) } as Partial<VisualSpec>);
  };

  const onDropWell = (e: React.DragEvent, well: "category" | "legend" | "values") => {
    e.preventDefault();
    const key = e.dataTransfer.getData("text/x-field");
    const f = table?.fields.find((x) => x.key === key);
    if (f) addField(f, well);
  };

  return (
    <div className="pbi-page">
      <PageHead
        eyebrow="Analyse"
        title={
          <span className="row gap-6">
            <button
              className="report-pick"
              onClick={(e) =>
                useUI.getState().openMenu(
                  e.clientX,
                  e.clientY + 10,
                  [
                    ...reports.map((r) => ({ label: r.name, icon: r.id === report.id ? "check" : "pie-chart", run: () => (setReportId(r.id), setPageId(null), setSelId(null), setCrosses([])) })),
                    { separator: true, label: "" },
                    { label: "Nouveau rapport vierge", icon: "plus", run: () => { const r = newReport(`Rapport ${reports.length + 1}`); saveReport(r); setReportId(r.id); } },
                    { label: "Depuis un modèle", icon: "template", children: TEMPLATES.map((t) => ({ label: t.label, icon: t.icon, run: () => { const r = newReport(t.label, t.build()); saveReport(r); setReportId(r.id); } })) },
                  ],
                  "Mes rapports",
                )
              }
            >
              {report.name} <Icon name="chevron-down" size={18} />
            </button>
          </span>
        }
        subtitle={edit ? "Glissez des champs sur un visuel, déplacez-le par sa barre de titre, redimensionnez-le par le coin. Cliquez sur une valeur pour filtrer tout le rapport." : "Mode lecture : cliquez sur une valeur pour filtrer les autres visuels."}
        actions={
          <>
            <button className="btn" onClick={() => void exportVisuals(page?.visuals || [])}>
              <Icon name="file-spreadsheet" size={15} /> Excel
            </button>
            <button
              className="btn btn-icon"
              title="Renommer / supprimer"
              onClick={(e) =>
                useUI.getState().openMenu(e.clientX - 200, e.clientY + 12, [
                  {
                    label: "Renommer le rapport",
                    icon: "type",
                    run: async () => {
                      const v = await new Promise<Record<string, unknown> | null>((resolve) => useUI.getState().setModal({ kind: "prompt", opts: { title: "Renommer le rapport", fields: [{ key: "name", label: "Nom", type: "text", required: true, span: 6 }], values: { name: report.name } }, resolve }));
                      if (v?.name) update((r) => ({ ...r, name: String(v.name) }));
                    },
                  },
                  { label: "Dupliquer le rapport", icon: "copy", run: () => { const r = { ...structuredClone(report), id: uid(), name: `${report.name} (copie)` }; saveReport(r); setReportId(r.id); } },
                  { separator: true, label: "" },
                  { label: "Supprimer le rapport", icon: "trash", danger: true, run: () => { deleteReport(report.id); setReportId(null); } },
                ])
              }
            >
              <Icon name="more-v" size={15} />
            </button>
            <button className={`btn ${edit ? "btn-primary" : ""}`} onClick={() => setEdit((v) => !v)}>
              <Icon name={edit ? "eye" : "pencil"} size={15} /> {edit ? "Lecture" : "Modifier"}
            </button>
          </>
        }
      />

      <div className={`pbi ${edit ? "editing" : ""}`}>
        <div className="pbi-main">
          {edit && (
            <form
              className="pbi-describe-bar"
              onSubmit={(e) => {
                e.preventDefault();
                if (!describe.trim()) return;
                const v = parseVisual(describe, custom);
                if (v) {
                  addVisual(v);
                  setDescribe("");
                }
              }}
            >
              <Icon name="sparkles" size={16} />
              <input className="grow" placeholder="Décrivez un visuel : « dépenses par fournisseur en barres », « CA par catégorie en anneau », « nombre de clients »…" value={describe} onChange={(e) => setDescribe(e.target.value)} />
              <button className="btn btn-sm btn-primary" type="submit" disabled={!describe.trim()}>
                Créer
              </button>
            </form>
          )}
          {crosses.length > 0 && (
            <div className="active-filters" style={{ marginBottom: 10 }}>
              {crosses.map((c) => {
                const f = vtable(c.table, custom)?.fields.find((x) => x.key === c.field);
                return (
                  <span key={c.from} className="filter-pill">
                    {f?.label} : {f?.label_ ? f.label_(c.value, view) : c.value || "(vide)"}
                    <button onClick={() => setCrosses((x) => x.filter((y) => y.from !== c.from))} aria-label="Retirer">
                      <Icon name="x" size={11} />
                    </button>
                  </span>
                );
              })}
              <button className="btn btn-xs btn-ghost" onClick={() => setCrosses([])}>
                Effacer les filtres
              </button>
            </div>
          )}
          <div className="pbi-canvas" ref={canvasRef} style={{ height: rows * ROW }} onClick={() => setSelId(null)}>
            {edit && <div className="pbi-grid" style={{ backgroundSize: `calc(100% / 12) ${ROW}px` }} />}
            {page?.visuals.length === 0 && (
              <div className="pbi-empty">
                <Icon name="pie-chart" size={30} />
                <p>Choisissez un type de visuel à droite, ou décrivez-le en une phrase ci-dessus.</p>
              </div>
            )}
            {page?.visuals.map((v) => {
              const g = drag?.id === v.id && ghost ? ghost : v;
              const myCross = crosses.find((c) => c.from === v.id);
              return (
                <div
                  key={v.id}
                  id={`vz-${v.id}`}
                  className={`pbi-visual ${sel?.id === v.id && edit ? "sel" : ""} ${drag?.id === v.id ? "dragging" : ""}`}
                  style={{ left: `calc(${(g.x / 12) * 100}% + 6px)`, top: g.y * ROW + 6, width: `calc(${(g.w / 12) * 100}% - 12px)`, height: g.h * ROW - 12 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (edit) setSelId(v.id);
                  }}
                  onContextMenu={(e) => visualMenu(e, v)}
                >
                  <div className="pbi-vhead" onPointerDown={(e) => startDrag(e, v, "move")}>
                    <span className="ellipsis grow">{v.title}</span>
                    {myCross && <Icon name="filter" size={12} className="faint" />}
                    <button className="pbi-vbtn" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => visualMenu(e, v)} aria-label="Options du visuel">
                      <Icon name="more-v" size={14} />
                    </button>
                  </div>
                  <div className="pbi-vbody">
                    <VisualView
                      spec={v}
                      crosses={crosses.filter((c) => c.from !== v.id)}
                      selected={myCross?.value ?? null}
                      onPick={(k) => {
                        setCrosses((c) => {
                          const rest = c.filter((x) => x.from !== v.id);
                          return k === null || !v.category ? rest : [...rest, { from: v.id, field: v.category, value: k, table: v.table }];
                        });
                      }}
                    />
                  </div>
                  {edit && <span className="pbi-resize" onPointerDown={(e) => startDrag(e, v, "size")} aria-hidden="true" />}
                </div>
              );
            })}
          </div>
          <div className="pbi-pages">
            {report.pages.map((p) => (
              <button
                key={p.id}
                className={`pbi-pagetab ${p.id === page?.id ? "on" : ""}`}
                onClick={() => (setPageId(p.id), setSelId(null), setCrosses([]))}
                onDoubleClick={async () => {
                  const v = await new Promise<Record<string, unknown> | null>((resolve) => useUI.getState().setModal({ kind: "prompt", opts: { title: "Renommer la page", fields: [{ key: "name", label: "Nom", type: "text", required: true, span: 6 }], values: { name: p.name } }, resolve }));
                  if (v?.name) update((r) => ({ ...r, pages: r.pages.map((x) => (x.id === p.id ? { ...x, name: String(v.name) } : x)) }));
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  useUI.getState().openMenu(e.clientX, e.clientY, [
                    { label: "Dupliquer la page", icon: "copy", run: () => update((r) => ({ ...r, pages: [...r.pages, { ...structuredClone(p), id: uid(), name: `${p.name} (copie)`, visuals: p.visuals.map((x) => ({ ...x, id: uid() })) }] })) },
                    { label: "Supprimer la page", icon: "trash", danger: true, disabled: report.pages.length < 2, run: () => update((r) => ({ ...r, pages: r.pages.filter((x) => x.id !== p.id) })) },
                  ]);
                }}
              >
                {p.name}
              </button>
            ))}
            {edit && (
              <button className="pbi-pagetab add" onClick={() => update((r) => ({ ...r, pages: [...r.pages, { id: uid(), name: `Page ${r.pages.length + 1}`, visuals: [] }] }))} title="Nouvelle page">
                <Icon name="plus" size={14} />
              </button>
            )}
          </div>
        </div>

        {edit && (
          <aside className="pbi-panes">
            <div className="pbi-tabs">
              {(["creer", "format", "filtres"] as Pane[]).map((p) => (
                <button key={p} className={pane === p ? "on" : ""} onClick={() => setPane(p)}>
                  {p === "creer" ? "Créer" : p === "format" ? "Format" : "Filtres"}
                </button>
              ))}
            </div>

            {pane === "creer" && (
              <>
                <div className="pbi-sec">
                  <div className="pbi-sec-t">Visualisations</div>
                  <div className="pbi-gallery">
                    {VISUAL_TYPES.map((t) => (
                      <button
                        key={t.type}
                        className={sel?.type === t.type ? "on" : ""}
                        title={t.label}
                        onClick={() => {
                          if (sel) updateVisual(sel.id, { type: t.type as VisualType });
                          else addVisual(newVisual(t.type, "factures", { title: t.label }));
                        }}
                      >
                        <Icon name={t.icon} size={17} />
                      </button>
                    ))}
                  </div>
                  {sel && (
                    <button className="btn btn-sm mt-8" style={{ width: "100%" }} onClick={() => addVisual(newVisual("column", sel.table, { title: "Nouveau visuel" }))}>
                      <Icon name="plus" size={13} /> Nouveau visuel
                    </button>
                  )}
                </div>
                {!sel ? (
                  <p className="muted small pbi-sec">Sélectionnez un visuel pour choisir ses données, ou cliquez sur un type ci-dessus pour en créer un.</p>
                ) : (
                  <>
                    <div className="pbi-sec">
                      <div className="pbi-sec-t">Données</div>
                      <select className="select" aria-label="Table de données" value={sel.table} onChange={(e) => updateVisual(sel.id, { table: e.target.value, category: undefined, legend: undefined, values: [], filters: [] })}>
                        {tables.map((t) => (
                          <option key={t.key} value={t.key}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                      <Well label="Axe / Catégorie" onDrop={(e) => onDropWell(e, "category")}>
                        {sel.category ? <WellItem label={fieldOf(sel.category)?.label || sel.category} onRemove={() => updateVisual(sel.id, { category: undefined })} /> : <span className="faint">Glissez un champ ici</span>}
                      </Well>
                      {["column", "stacked", "line", "area", "bar", "matrix"].includes(sel.type) && (
                        <Well label="Légende (séries)" onDrop={(e) => onDropWell(e, "legend")}>
                          {sel.legend ? <WellItem label={fieldOf(sel.legend)?.label || sel.legend} onRemove={() => updateVisual(sel.id, { legend: undefined })} /> : <span className="faint">Facultatif</span>}
                        </Well>
                      )}
                      <Well label="Valeurs" onDrop={(e) => onDropWell(e, "values")}>
                        {sel.values.length === 0 && <span className="faint">Nombre de lignes (par défaut)</span>}
                        {sel.values.map((v, i) => (
                          <div key={v.field + i} className="well-item">
                            <span className="ellipsis grow">{fieldOf(v.field)?.label || v.field}</span>
                            <select value={v.agg} onChange={(e) => updateVisual(sel.id, { values: sel.values.map((x, j) => (j === i ? { ...x, agg: e.target.value as Agg } : x)) })} aria-label="Agrégation">
                              {(Object.keys(AGG_LABELS) as Agg[]).map((a) => (
                                <option key={a} value={a}>
                                  {AGG_LABELS[a]}
                                </option>
                              ))}
                            </select>
                            <button onClick={() => updateVisual(sel.id, { values: sel.values.filter((_, j) => j !== i) })} aria-label="Retirer">
                              <Icon name="x" size={12} />
                            </button>
                          </div>
                        ))}
                      </Well>
                    </div>
                    <div className="pbi-sec">
                      <div className="pbi-sec-t">Champs</div>
                      <input className="input input-sm" placeholder="Rechercher un champ…" value={fieldQ} onChange={(e) => setFieldQ(e.target.value)} />
                      <div className="pbi-fields">
                        {groups.map((g) => (
                          <div key={g}>
                            <div className="pbi-fgroup">{g}</div>
                            {fields
                              .filter((f) => f.group === g && f.kind !== "text")
                              .map((f) => (
                                <button
                                  key={f.key}
                                  className={`pbi-field ${[sel.category, sel.legend, ...sel.values.map((v) => v.field)].includes(f.key) ? "on" : ""}`}
                                  draggable
                                  onDragStart={(e) => e.dataTransfer.setData("text/x-field", f.key)}
                                  onClick={() => addField(f)}
                                  title="Cliquez pour ajouter, ou glissez vers une zone"
                                >
                                  <span className={`fk ${f.kind}`}>{f.kind === "num" ? "Σ" : f.kind === "date" ? "📅" : "Aa"}</span>
                                  <span className="ellipsis">{f.label.replace(`${g} › `, "")}</span>
                                </button>
                              ))}
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </>
            )}

            {pane === "format" &&
              (!sel ? (
                <p className="muted small pbi-sec">Sélectionnez un visuel.</p>
              ) : (
                <div className="pbi-sec col">
                  <label className="field">
                    <span className="field-label">Titre</span>
                    <input className="input" value={sel.title} onChange={(e) => updateVisual(sel.id, { title: e.target.value })} />
                  </label>
                  {sel.type === "text" && (
                    <label className="field">
                      <span className="field-label">Texte</span>
                      <textarea className="textarea" rows={6} value={sel.text || ""} onChange={(e) => updateVisual(sel.id, { text: e.target.value })} />
                    </label>
                  )}
                  {sel.type === "gauge" && (
                    <label className="field">
                      <span className="field-label">Objectif</span>
                      <input className="input" type="number" value={sel.target ?? ""} onChange={(e) => updateVisual(sel.id, { target: Number(e.target.value) || undefined })} />
                    </label>
                  )}
                  <label className="field">
                    <span className="field-label">Tri</span>
                    <select className="select" value={sel.sort || ""} onChange={(e) => updateVisual(sel.id, { sort: (e.target.value || undefined) as VisualSpec["sort"] })}>
                      <option value="">Automatique</option>
                      <option value="value-desc">Valeur décroissante</option>
                      <option value="value-asc">Valeur croissante</option>
                      <option value="label">Ordre naturel (dates, A→Z)</option>
                    </select>
                  </label>
                  <label className="field">
                    <span className="field-label">Afficher seulement les N premiers</span>
                    <input className="input" type="number" min={0} value={sel.top ?? ""} placeholder="Tous" onChange={(e) => updateVisual(sel.id, { top: Number(e.target.value) || undefined })} />
                  </label>
                  <label className="row gap-6">
                    <input type="checkbox" checked={sel.showLabels !== false} onChange={(e) => updateVisual(sel.id, { showLabels: e.target.checked })} /> Étiquettes de données
                  </label>
                  <label className="row gap-6">
                    <input type="checkbox" checked={sel.showLegend !== false} onChange={(e) => updateVisual(sel.id, { showLegend: e.target.checked })} /> Légende
                  </label>
                  <div className="field">
                    <span className="field-label">Couleurs</span>
                    <div className="row wrap gap-6">
                      {Object.entries(PALETTES).map(([k, cs]) => (
                        <button key={k} className={`pal ${(sel.palette || "nova") === k ? "on" : ""}`} onClick={() => updateVisual(sel.id, { palette: k })} title={k}>
                          {cs.slice(0, 5).map((c, i) => (
                            <i key={i} style={{ background: c }} />
                          ))}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="row gap-6">
                    <label className="field grow">
                      <span className="field-label">Largeur (1–12)</span>
                      <input className="input" type="number" min={2} max={12} value={sel.w} onChange={(e) => updateVisual(sel.id, { w: Math.max(2, Math.min(12 - sel.x, Number(e.target.value) || 2)) })} />
                    </label>
                    <label className="field grow">
                      <span className="field-label">Hauteur</span>
                      <input className="input" type="number" min={2} max={30} value={sel.h} onChange={(e) => updateVisual(sel.id, { h: Math.max(2, Number(e.target.value) || 2) })} />
                    </label>
                  </div>
                  <button className="btn btn-sm" onClick={() => useUI.getState().toast(pinVisual(report.id, sel.id) ? "Épinglé sur le tableau de bord" : "Déjà épinglé", "success")}>
                    <Icon name="pin" size={13} /> Épingler à l&apos;accueil
                  </button>
                </div>
              ))}

            {pane === "filtres" &&
              (!sel ? (
                <p className="muted small pbi-sec">Sélectionnez un visuel.</p>
              ) : (
                <FiltersPane spec={sel} fields={table?.fields || []} onChange={(filters) => updateVisual(sel.id, { filters })} />
              ))}
          </aside>
        )}
      </div>
    </div>
  );
}

function Well({ label, children, onDrop }: { label: string; children: React.ReactNode; onDrop: (e: React.DragEvent) => void }) {
  const [over, setOver] = useState(false);
  return (
    <div
      className={`well ${over ? "over" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        onDrop(e);
      }}
    >
      <div className="well-l">{label}</div>
      {children}
    </div>
  );
}

function WellItem({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <div className="well-item">
      <span className="ellipsis grow">{label}</span>
      <button onClick={onRemove} aria-label="Retirer">
        <Icon name="x" size={12} />
      </button>
    </div>
  );
}

function FiltersPane({ spec, fields, onChange }: { spec: VisualSpec; fields: VField[]; onChange: (f: VisualFilter[]) => void }) {
  const filters = spec.filters || [];
  const set = (i: number, patch: Partial<VisualFilter>) => onChange(filters.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const usable = fields.filter((f) => f.kind !== "text" && f.key !== "__count");
  return (
    <div className="pbi-sec col">
      <p className="muted small">Filtres propres à ce visuel. Les clics sur les autres visuels filtrent aussi celui-ci.</p>
      {filters.map((f, i) => {
        const fd = fields.find((x) => x.key === f.field);
        return (
          <div key={i} className="filter-box">
            <select className="select" aria-label="Champ filtré" value={f.field} onChange={(e) => set(i, { field: e.target.value, op: fields.find((x) => x.key === e.target.value)?.kind === "date" ? "period" : "eq", value: "" })}>
              {usable.map((x) => (
                <option key={x.key} value={x.key}>
                  {x.label}
                </option>
              ))}
            </select>
            <div className="row gap-6">
              <select className="select" aria-label="Condition" value={f.op} onChange={(e) => set(i, { op: e.target.value as VisualFilter["op"] })}>
                {fd?.kind === "date" ? (
                  <option value="period">période</option>
                ) : fd?.kind === "num" ? (
                  <>
                    <option value="gt">supérieur à</option>
                    <option value="lt">inférieur à</option>
                    <option value="eq">égal à</option>
                  </>
                ) : (
                  <>
                    <option value="eq">est</option>
                    <option value="neq">n&apos;est pas</option>
                    <option value="contains">contient</option>
                  </>
                )}
              </select>
              {f.op === "period" ? (
                <select className="select" aria-label="Valeur" value={f.value} onChange={(e) => set(i, { value: e.target.value })}>
                  <option value="">Choisir…</option>
                  {PERIOD_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : (
                <FilterValue field={fd} spec={spec} value={f.value} onChange={(v) => set(i, { value: v })} op={f.op} />
              )}
              <button className="btn btn-ghost btn-icon btn-sm" onClick={() => onChange(filters.filter((_, j) => j !== i))} aria-label="Retirer le filtre">
                <Icon name="x" size={13} />
              </button>
            </div>
          </div>
        );
      })}
      <button className="btn btn-sm" onClick={() => usable[0] && onChange([...filters, { field: usable.find((f) => f.kind === "cat")?.key || usable[0].key, op: "eq", value: "" }])}>
        <Icon name="plus" size={13} /> Ajouter un filtre
      </button>
    </div>
  );
}

function FilterValue({ field, spec, value, onChange, op }: { field: VField | undefined; spec: VisualSpec; value: string; onChange: (v: string) => void; op: VisualFilter["op"] }) {
  const view = useView();
  const custom = useDB((s) => s.custom);
  const opts = useMemo(() => {
    if (!field || field.kind !== "cat" || op === "contains") return null;
    const t = vtable(spec.table, custom);
    if (!t) return null;
    const keys = [...new Set(t.rows(view).map((r) => String(field.get(r, view) ?? "")))].slice(0, 200);
    return keys.map((k) => ({ k, l: k === "" ? "(vide)" : field.label_ ? field.label_(k, view) : k })).sort((a, b) => a.l.localeCompare(b.l, "fr"));
  }, [field, spec.table, view, custom, op]);
  if (opts)
    return (
      <select className="select grow" aria-label="Valeur" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choisir…</option>
        {opts.map((o) => (
          <option key={o.k} value={o.k}>
            {o.l}
          </option>
        ))}
      </select>
    );
  return <input className="input grow" value={value} onChange={(e) => onChange(e.target.value)} placeholder="Valeur" />;
}
