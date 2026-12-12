"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { CollectionDef, DBView, FieldDef, Rec } from "@/lib/types";
import { displayStatus, newRecordLabel, statusOptions } from "@/lib/schema";
import { db, useDB, useList, useView } from "@/lib/store";
import { useActionCtx, useUI } from "@/lib/ui";
import { LINE_MAP, STATION_MAP, stationForPath } from "@/lib/lines";
import { invoiceRemaining, supplierInvoiceRemaining } from "@/lib/calc";
import { money, norm, plural } from "@/lib/format";
import { inPeriod, periodRange, PERIOD_OPTIONS } from "@/lib/periods";
import { recordTitle } from "@/lib/coerce";
import { effectiveFields, listColumns, updateLayout } from "@/lib/custom";
import { exportCollection } from "@/lib/excel";
import { recordMenu } from "@/lib/menus";
import { canWrite } from "@/lib/security";
import { isFiscalLocked } from "@/lib/chain";
import { Empty, PageHead, StatusBadge, lineStyle } from "../bits";
import { FieldValue } from "../fields/FieldValue";
import LineBar from "../LineBar";
import Icon from "../Icon";
import Kanban from "./Kanban";

const NUMERIC = new Set(["money", "number", "percent", "hours"]);
const NONE = "__vide";

export function cellValue(key: string, f: FieldDef | undefined, r: Rec, view: DBView): unknown {
  if (!f) return r[key];
  return f.compute ? f.compute(r, view) : r[f.key];
}

function matchesStatus(def: CollectionDef, r: Rec, view: DBView, statut: string): boolean {
  if (statut === "retard") return displayStatus(def, r, view)?.value === "retard";
  if (statut === "ouvert") {
    if (def.key === "factures") return ["emise", "partielle"].includes(r.status) && invoiceRemaining(view, r) > 0;
    if (def.key === "factures-fournisseurs") return supplierInvoiceRemaining(view, r) > 0;
    return !["termine", "payee", "annulee", "ferme", "resolu", "gagne", "perdu", "livree", "facture"].includes(r[def.statusField || "status"]);
  }
  return r[def.statusField || "status"] === statut;
}

function facetKeyOf(f: FieldDef, r: Rec, view: DBView): string {
  const v = cellValue(f.key, f, r, view);
  if (v === undefined || v === null || v === "") return NONE;
  if (typeof v === "boolean") return v ? "true" : "false";
  return String(v);
}

function facetLabel(f: FieldDef, value: string, view: DBView): string {
  if (value === NONE) return "Non renseigné";
  if (f.type === "relation") return recordTitle(f.relation!, view.get(f.relation!, value), view) || "?";
  if (f.type === "select") return f.options?.find((o) => String(o.value) === value)?.label ?? value;
  if (f.type === "boolean") return value === "true" ? "Oui" : "Non";
  return value;
}

export default function ListView({ def }: { def: CollectionDef }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const view = useView();
  const ctx = useActionCtx();
  const custom = useDB((s) => s.custom);
  const studio = useUI((s) => s.studio);
  const all = useList(def.key);
  const station = stationForPath(pathname, params) || STATION_MAP[def.key];
  const line = LINE_MAP[def.line];
  const write = canWrite(def.line);
  const fields = useMemo(() => effectiveFields(def, custom), [def, custom]);
  const fieldBy = useMemo(() => new Map(fields.map((f) => [f.key, f])), [fields]);

  const statut = params.get("statut");
  const periode = params.get("periode");
  const sens = params.get("sens");
  const origine = params.get("origine");
  const vue = params.get("vue") || (def.kanban && ["opportunites", "taches", "candidats", "sav", "qualite"].includes(def.key) ? "kanban" : "table");
  const [q, setQ] = useState(params.get("q") || "");
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>(def.defaultSort || (def.dateField ? { key: def.dateField, dir: "desc" } : { key: def.columns[0], dir: "asc" }));
  const [limit, setLimit] = useState(150);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<string | null>(null);
  const [split, setSplit] = useState(false);
  const [colsOpen, setColsOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const relFilters = def.fields.filter((f) => f.type === "relation" && params.get(f.key));
  const range = periodRange(periode);
  const facetFields = (def.facets || []).map((k) => fieldBy.get(k)).filter((f): f is FieldDef => !!f);
  const facetSel = Object.fromEntries(facetFields.map((f) => [f.key, params.get(`f_${f.key}`)]).filter(([, v]) => v)) as Record<string, string>;

  const setParam = (k: string, v: string | null) => {
    const p = new URLSearchParams(params.toString());
    if (v === null || v === "") p.delete(k);
    else p.set(k, v);
    const s = p.toString();
    router.replace(`${pathname}${s ? `?${s}` : ""}`, { scroll: false });
  };

  // Raccourci « N » : nouvelle fiche ; « / » dans la liste : recherche locale
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable=true]") || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.toLowerCase() === "n" && !def.noCreate && write) {
        e.preventDefault();
        router.push(`/${def.key}/nouveau`);
      } else if (e.key === "f") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [def, router, write]);

  // Base : tous les filtres sauf statut et catégories
  const base = useMemo(() => {
    const n = norm(q);
    return all.filter((r) => {
      if (sens && def.key === "paiements" && r.direction !== sens) return false;
      if (origine && (r.origin as { id?: string } | undefined)?.id !== origine) return false;
      for (const f of relFilters) if (r[f.key] !== params.get(f.key)) return false;
      if (range && def.dateField && !inPeriod(r[def.dateField], range)) return false;
      if (n) {
        const hay = norm([def.title(r, view), def.subtitle?.(r, view), r.number, r.ref, r.email, r.city, r.label, r.reference, r.supplierRef, r.barcode].filter(Boolean).join(" "));
        if (!n.split(/\s+/).every((t) => hay.includes(t))) return false;
      }
      return true;
    });
  }, [all, q, sens, origine, relFilters, params, range, def, view]);

  const applyFacets = (rows: Rec[], except?: string) =>
    rows.filter((r) => {
      for (const f of facetFields) {
        if (f.key === except || !facetSel[f.key]) continue;
        if (facetKeyOf(f, r, view) !== facetSel[f.key]) return false;
      }
      return true;
    });
  const faceted = useMemo(() => applyFacets(base), [base, facetSel, facetFields, view]); // eslint-disable-line react-hooks/exhaustive-deps

  const facetCounts = useMemo(
    () =>
      facetFields.map((f) => {
        const rows = applyFacets(base, f.key);
        const m = new Map<string, number>();
        for (const r of rows) {
          const k = facetKeyOf(f, r, view);
          m.set(k, (m.get(k) || 0) + 1);
        }
        let entries = [...m.entries()].map(([value, n]) => ({ value, n, label: facetLabel(f, value, view) }));
        if (f.type === "select" && f.options) entries.sort((a, b) => f.options!.findIndex((o) => String(o.value) === a.value) - f.options!.findIndex((o) => String(o.value) === b.value));
        else entries.sort((a, b) => (a.value === NONE ? 1 : b.value === NONE ? -1 : b.n - a.n || a.label.localeCompare(b.label, "fr")));
        return { f, entries, total: rows.length };
      }),
    [base, facetSel, facetFields, view], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const rows = useMemo(() => (statut ? faceted.filter((r) => matchesStatus(def, r, view, statut)) : faceted), [faceted, statut, def, view]);

  const colKeys = listColumns(def, custom);
  const cols = colKeys.map((k) => ({ key: k, f: fieldBy.get(k) }));
  const sorted = useMemo(() => {
    const f = fieldBy.get(sort.key);
    const val = (r: Rec) => {
      const v = cellValue(sort.key, f, r, view);
      if (f?.type === "relation") return norm(recordTitle(f.relation!, view.get(f.relation!, v as string), view));
      if (f?.type === "select") return f.options?.findIndex((o) => String(o.value) === String(v)) ?? 0;
      return v;
    };
    const withVals = rows.map((r) => ({ r, v: val(r) }));
    const empty = (x: unknown) => x === undefined || x === null || x === "";
    withVals.sort((a, b) => {
      if (empty(a.v)) return empty(b.v) ? 0 : 1;
      if (empty(b.v)) return -1;
      const c = typeof a.v === "number" && typeof b.v === "number" ? a.v - b.v : String(a.v).localeCompare(String(b.v), "fr", { numeric: true });
      return sort.dir === "asc" ? c : -c;
    });
    return withVals.map((w) => w.r);
  }, [rows, sort, fieldBy, view]);

  // Compteurs par statut
  const chips = useMemo(() => {
    if (!def.statusField) return [];
    const out = statusOptions(def).map((o) => ({ value: String(o.value), label: o.label, tone: o.tone, n: faceted.filter((r) => r[def.statusField!] === o.value).length }));
    if (def.key === "factures" || def.key === "factures-fournisseurs" || def.key === "taches") {
      const late = faceted.filter((r) => displayStatus(def, r, view)?.value === "retard").length;
      out.unshift({ value: "retard", label: def.key === "factures-fournisseurs" ? "Échues" : "En retard", tone: "danger", n: late });
    }
    return out.filter((c) => c.n > 0 || c.value === statut);
  }, [faceted, def, view, statut]);

  const totals = cols.map((c) => (c.f?.type === "money" ? sorted.reduce((s, r) => s + (def.key === "paiements" && r.direction === "sortie" ? -1 : 1) * (Number(cellValue(c.key, c.f, r, view)) || 0), 0) : null));
  const hasTotals = totals.some((t) => t !== null);

  const createHref = (() => {
    const p = new URLSearchParams();
    for (const f of relFilters) p.set(f.key, params.get(f.key)!);
    for (const [k, v] of Object.entries(facetSel)) if (v !== NONE && fieldBy.get(k)?.type !== "boolean") p.set(k, v);
    if (def.key === "paiements" && sens) p.set("direction", sens);
    const s = p.toString();
    return `/${def.key}/nouveau${s ? `?${s}` : ""}`;
  })();

  const title = station?.label || def.label;
  const pills: { label: string; clear: () => void }[] = [];
  for (const f of relFilters) {
    const r = view.get(f.relation!, params.get(f.key)!);
    pills.push({ label: `${f.label} : ${recordTitle(f.relation!, r, view) || "?"}`, clear: () => setParam(f.key, null) });
  }
  if (origine) {
    const o = all.find((r) => (r.origin as { id?: string })?.id === origine)?.origin as { number?: string } | undefined;
    pills.push({ label: `Créés depuis ${o?.number || "le document"}`, clear: () => setParam("origine", null) });
  }

  const selRows = sorted.filter((r) => sel.has(r.id));
  const toggle = (id: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const allOnPage = sorted.slice(0, limit);
  const allChecked = allOnPage.length > 0 && allOnPage.every((r) => sel.has(r.id));
  const fiscal = ["factures", "avoirs", "tickets-caisse", "clotures"].includes(def.key);

  const bulkStatus = (e: React.MouseEvent) => {
    if (!def.statusField) return;
    const opts = statusOptions(def);
    useUI.getState().openMenu(
      e.clientX,
      e.clientY,
      opts.map((o) => ({
        label: o.label,
        run: () => {
          let n = 0;
          for (const r of selRows) if (db.update(def.key, r.id, { [def.statusField!]: o.value })) n++;
          ctx.toast(`${n} fiche(s) passée(s) en « ${o.label} »`, "success");
        },
      })),
      "Changer le statut",
    );
  };
  const bulkDelete = async () => {
    if (!(await ctx.confirm(`Supprimer ${plural(selRows.length, "fiche", "fiches")} ? Cette action est définitive.`))) return;
    let n = 0;
    for (const r of selRows) if (!(fiscal && (r.number || isFiscalLocked(def.key, r))) && db.remove(def.key, r.id)) n++;
    setSel(new Set());
    ctx.toast(`${n} fiche(s) supprimée(s)`, "success");
  };

  const openRow = (r: Rec, e?: React.MouseEvent) => {
    if (e && (e.metaKey || e.ctrlKey)) return window.open(`/${def.key}/${r.id}`, "_blank");
    if (split) setPreview(r.id);
    else router.push(`/${def.key}/${r.id}`);
  };

  const previewRec = preview ? view.get(def.key, preview) : undefined;

  return (
    <div style={lineStyle(def.line)}>
      <PageHead
        line={def.line}
        eyebrow={line.name}
        title={title}
        subtitle={station?.description || def.description}
        actions={
          <>
            <button className="btn" onClick={() => void exportCollection(def, selRows.length ? selRows : sorted, view)} title="Exporter en Excel (.xlsx)">
              <Icon name="file-spreadsheet" size={15} /> Excel
            </button>
            {!def.noCreate && write && (
              <Link href={createHref} className="btn btn-primary" title="Raccourci : N">
                <Icon name="plus" size={15} /> {newRecordLabel(def)}
              </Link>
            )}
          </>
        }
      />
      <LineBar line={def.line} here={station?.key} />

      {/* Catégories principales (façon Diapason) */}
      {facetCounts[0] && facetCounts[0].entries.length > 1 && (
        <div className="facet-tabs" role="tablist" aria-label={facetCounts[0].f.label}>
          <button role="tab" aria-selected={!facetSel[facetCounts[0].f.key]} className={`facet-tab ${!facetSel[facetCounts[0].f.key] ? "on" : ""}`} onClick={() => setParam(`f_${facetCounts[0].f.key}`, null)}>
            <span className="ft-ic">
              <Icon name="layers" size={16} />
            </span>
            <span className="ft-txt">
              <b>Tout</b>
              <small>{facetCounts[0].total}</small>
            </span>
          </button>
          {facetCounts[0].entries.slice(0, 14).map((e) => {
            const f = facetCounts[0].f;
            const color = f.relation === "categories" ? view.get("categories", e.value)?.color : undefined;
            const on = facetSel[f.key] === e.value;
            return (
              <button
                key={e.value}
                role="tab"
                aria-selected={on}
                className={`facet-tab ${on ? "on" : ""}`}
                style={color ? ({ ["--fc" as string]: color } as React.CSSProperties) : undefined}
                onClick={() => setParam(`f_${f.key}`, on ? null : e.value)}
                onContextMenu={(ev) => {
                  if (f.type !== "relation" || e.value === NONE) return;
                  ev.preventDefault();
                  ev.stopPropagation();
                  useUI.getState().openMenu(ev.clientX, ev.clientY, [
                    { label: `Ouvrir la fiche « ${e.label} »`, icon: "arrow-right", run: () => router.push(`/${f.relation}/${e.value}`) },
                    { label: "Filtrer sur cette valeur", icon: "filter", run: () => setParam(`f_${f.key}`, e.value) },
                  ]);
                }}
              >
                <span className="ft-ic">{f.relation === "categories" ? <span className="ft-dot" /> : <Icon name={f.relation ? "tag" : "circle-dot"} size={15} />}</span>
                <span className="ft-txt">
                  <b className="ellipsis">{e.label}</b>
                  <small>{e.n}</small>
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className="toolbar">
        <div className="search-mini">
          <Icon name="search" size={15} />
          <input ref={searchRef} className="input" placeholder={`Filtrer ${def.label.toLowerCase()}…`} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {facetCounts.slice(1).map(({ f, entries }) =>
          entries.length > 1 || facetSel[f.key] ? (
            <button
              key={f.key}
              className={`chip drop ${facetSel[f.key] ? "on" : ""}`}
              onClick={(e) => {
                if (facetSel[f.key]) return setParam(`f_${f.key}`, null);
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                useUI.getState().openMenu(
                  r.left,
                  r.bottom + 6,
                  entries.slice(0, 30).map((x) => ({ label: x.label, hint: String(x.n), run: () => setParam(`f_${f.key}`, x.value) })),
                  f.label,
                );
              }}
            >
              {facetSel[f.key] ? (
                <>
                  {f.label} : {facetLabel(f, facetSel[f.key], view)} <Icon name="x" size={12} />
                </>
              ) : (
                <>
                  {f.label} <Icon name="chevron-down" size={12} />
                </>
              )}
            </button>
          ) : null,
        )}
        {def.dateField && (
          <select className="select chip-select" value={periode || ""} onChange={(e) => setParam("periode", e.target.value || null)} aria-label="Période">
            <option value="">Toutes les dates</option>
            {PERIOD_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        )}
        <div className="grow" />
        {vue !== "kanban" && (
          <>
            <button className={`btn btn-sm btn-ghost ${split ? "on" : ""}`} onClick={() => (setSplit((v) => !v), setPreview(null))} title="Aperçu à côté de la liste">
              <Icon name="columns-2" size={15} /> Aperçu
            </button>
            <div style={{ position: "relative" }}>
              <button className={`btn btn-sm btn-ghost ${colsOpen || studio ? "on" : ""}`} onClick={() => setColsOpen((v) => !v)} title="Choisir les colonnes">
                <Icon name="columns" size={15} /> Colonnes
              </button>
              {colsOpen && <ColumnChooser def={def} fields={fields} cols={colKeys} onClose={() => setColsOpen(false)} />}
            </div>
          </>
        )}
        {def.kanban && (
          <div className="segmented">
            <button className={vue !== "kanban" ? "on" : ""} onClick={() => setParam("vue", "table")}>
              <Icon name="table" size={14} /> Liste
            </button>
            <button className={vue === "kanban" ? "on" : ""} onClick={() => setParam("vue", "kanban")}>
              <Icon name="kanban" size={14} /> Tableau
            </button>
          </div>
        )}
      </div>

      {chips.length > 0 && vue !== "kanban" && (
        <div className="chips" style={{ marginBottom: 14 }}>
          <button className={`chip ${!statut ? "on" : ""}`} onClick={() => setParam("statut", null)}>
            Tous <span className="n">{faceted.length}</span>
          </button>
          {statut === "ouvert" && (
            <button className="chip on" onClick={() => setParam("statut", null)}>
              À régler <span className="n">{rows.length}</span>
            </button>
          )}
          {chips.map((c) => (
            <button key={c.value} className={`chip tone-chip tone-${c.tone || "neutral"} ${statut === c.value ? "on" : ""}`} onClick={() => setParam("statut", statut === c.value ? null : c.value)}>
              {c.label} <span className="n">{c.n}</span>
            </button>
          ))}
        </div>
      )}

      {pills.length > 0 && (
        <div className="active-filters">
          {pills.map((p) => (
            <span key={p.label} className="filter-pill">
              {p.label}
              <button onClick={p.clear} aria-label="Retirer le filtre">
                <Icon name="x" size={11} />
              </button>
            </span>
          ))}
        </div>
      )}

      {sel.size > 0 && (
        <div className="bulk-bar">
          <Icon name="check-check" size={16} />
          <b>{plural(sel.size, "sélectionnée", "sélectionnées")}</b>
          <button className="btn btn-sm" onClick={() => void exportCollection(def, selRows, view)}>
            <Icon name="file-spreadsheet" size={14} /> Exporter
          </button>
          {write && def.statusField && !fiscal && (
            <button className="btn btn-sm" onClick={bulkStatus}>
              <Icon name="refresh" size={14} /> Changer le statut
            </button>
          )}
          {write && !def.noCreate && (
            <button className="btn btn-sm btn-danger" onClick={() => void bulkDelete()}>
              <Icon name="trash" size={14} /> Supprimer
            </button>
          )}
          <button className="btn btn-sm btn-ghost" style={{ marginLeft: "auto" }} onClick={() => setSel(new Set())}>
            Tout désélectionner
          </button>
        </div>
      )}

      {vue === "kanban" && def.kanban ? (
        <Kanban def={def} rows={sorted} />
      ) : (
        <div className={`list-split ${split ? "on" : ""}`}>
          <div className="card list-card">
            {sorted.length === 0 ? (
              <Empty
                line={def.line}
                title={all.length ? "Aucun résultat" : "Rien ici pour l'instant"}
                text={all.length ? "Aucune fiche ne correspond à ces filtres." : `Créez ${def.feminine ? "votre première" : "votre premier"} ${def.singular} ou déposez un fichier : l'IA s'occupe de l'import.`}
                action={
                  <div className="row">
                    {!def.noCreate && write && (
                      <Link href={createHref} className="btn btn-primary">
                        <Icon name="plus" size={15} /> {newRecordLabel(def)}
                      </Link>
                    )}
                    {!all.length && (
                      <Link href="/depot" className="btn">
                        <Icon name="sparkles" size={15} /> Importer avec l&apos;IA
                      </Link>
                    )}
                  </div>
                }
              />
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th className="check-col">
                        <input type="checkbox" checked={allChecked} onChange={() => setSel(allChecked ? new Set() : new Set(allOnPage.map((r) => r.id)))} aria-label="Tout sélectionner" />
                      </th>
                      {cols.map((c) => {
                        const numeric = c.f && NUMERIC.has(c.f.type);
                        return (
                          <th
                            key={c.key}
                            className={`sortable ${numeric ? "num" : ""}`}
                            onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key && s.dir === "asc" ? "desc" : "asc" }))}
                            aria-sort={sort.key === c.key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              useUI.getState().openMenu(e.clientX, e.clientY, [
                                { label: "Trier A → Z / croissant", icon: "arrow-up", run: () => setSort({ key: c.key, dir: "asc" }) },
                                { label: "Trier Z → A / décroissant", icon: "arrow-down", run: () => setSort({ key: c.key, dir: "desc" }) },
                                { label: "Masquer cette colonne", icon: "eye-off", disabled: cols.length < 2, run: () => updateLayout(def.key, (l) => ({ ...l, columns: colKeys.filter((k) => k !== c.key) })) },
                                { label: "Choisir les colonnes…", icon: "columns", run: () => setColsOpen(true) },
                              ], c.f?.label);
                            }}
                          >
                            {c.f?.label ?? c.key}
                            {sort.key === c.key && <span style={{ marginLeft: 4 }}>{sort.dir === "asc" ? "↑" : "↓"}</span>}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {sorted.slice(0, limit).map((r) => (
                      <tr
                        key={r.id}
                        className={`${sel.has(r.id) ? "sel" : ""} ${preview === r.id ? "previewed" : ""}`}
                        onClick={(e) => openRow(r, e)}
                        onDoubleClick={() => router.push(`/${def.key}/${r.id}`)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          useUI.getState().openMenu(e.clientX, e.clientY, recordMenu(def, r, ctx), def.title(r, view));
                        }}
                      >
                        <td className="check-col" onClick={(e) => e.stopPropagation()}>
                          <input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} aria-label="Sélectionner" />
                        </td>
                        {cols.map((c, i) => {
                          const numeric = c.f && NUMERIC.has(c.f.type);
                          if (c.key === def.statusField)
                            return (
                              <td key={c.key}>
                                <StatusBadge opt={displayStatus(def, r, view)} />
                              </td>
                            );
                          if (def.key === "paiements" && c.key === "direction")
                            return (
                              <td key={c.key}>
                                <span className={r.direction === "sortie" ? "neg" : "pos"} style={{ fontWeight: 600 }}>
                                  {r.direction === "sortie" ? "↘ Sortie" : "↗ Entrée"}
                                </span>
                              </td>
                            );
                          const v = cellValue(c.key, c.f, r, view);
                          if (c.f?.relation === "categories" && v) {
                            const cat = view.get("categories", v as string);
                            return (
                              <td key={c.key}>
                                <span className="cat-pill" style={{ ["--fc" as string]: cat?.color || "var(--ac)" } as React.CSSProperties}>
                                  {cat?.name || "?"}
                                </span>
                              </td>
                            );
                          }
                          return (
                            <td key={c.key} className={`${numeric ? "num" : ""} ${i === 0 ? "primary-cell" : ""}`}>
                              {i === 0 ? (
                                <Link href={`/${def.key}/${r.id}`} onClick={(e) => e.stopPropagation()}>
                                  {c.f?.type === "relation" || c.f?.type === "select" || c.f?.type === "date" ? <FieldValue f={c.f} v={v} view={view} /> : v ? String(v) : def.title(r, view)}
                                </Link>
                              ) : (
                                <FieldValue f={c.f} v={v} view={view} link />
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                  {hasTotals && (
                    <tfoot>
                      <tr>
                        <td />
                        {cols.map((c, i) => (
                          <td key={c.key} className={totals[i] !== null ? "num" : ""}>
                            {i === 0 ? plural(sorted.length, "ligne", "lignes") : totals[i] !== null ? money(totals[i]) : ""}
                          </td>
                        ))}
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            )}
            {sorted.length > limit && (
              <div className="center" style={{ padding: 14 }}>
                <button className="btn" onClick={() => setLimit((l) => l + 300)}>
                  Afficher plus ({sorted.length - limit} restantes)
                </button>
              </div>
            )}
          </div>
          {split && (
            <aside className="card list-preview">
              {previewRec ? (
                <PreviewPane def={def} rec={previewRec} fields={fields} />
              ) : (
                <div className="muted small center" style={{ padding: 40 }}>
                  <Icon name="panel-right" size={26} />
                  <p className="mt-8">Cliquez sur une ligne pour l&apos;afficher ici. Double-clic pour ouvrir la fiche.</p>
                </div>
              )}
            </aside>
          )}
        </div>
      )}
    </div>
  );
}

function PreviewPane({ def, rec, fields }: { def: CollectionDef; rec: Rec; fields: FieldDef[] }) {
  const view = useView();
  const shown = fields
    .filter((f) => !f.hidden && f.type !== "lines" && f.type !== "components")
    .map((f) => ({ f, v: f.compute ? f.compute(rec, view) : rec[f.key] }))
    .filter((x) => x.v !== undefined && x.v !== null && x.v !== "" && !(Array.isArray(x.v) && !x.v.length))
    .slice(0, 16);
  return (
    <div className="col gap-16" style={{ padding: 18 }}>
      <div>
        <div className="tiny upper muted strong">{def.singular}</div>
        <div className="title-md">{def.title(rec, view)}</div>
        {def.subtitle && <div className="muted small">{def.subtitle(rec, view)}</div>}
      </div>
      <dl className="kv">
        {shown.map(({ f, v }) => (
          <div key={f.key} style={{ display: "contents" }}>
            <dt>{f.label}</dt>
            <dd>
              <FieldValue f={f} v={v} view={view} link />
            </dd>
          </div>
        ))}
      </dl>
      <Link href={`/${def.key}/${rec.id}`} className="btn btn-primary">
        Ouvrir la fiche <Icon name="arrow-right" size={14} />
      </Link>
    </div>
  );
}

function ColumnChooser({ def, fields, cols, onClose }: { def: CollectionDef; fields: FieldDef[]; cols: string[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const k = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && onClose();
    const t = setTimeout(() => document.addEventListener("mousedown", k), 0);
    return () => {
      clearTimeout(t);
      document.removeEventListener("mousedown", k);
    };
  }, [onClose]);
  const usable = fields.filter((f) => !["lines", "components", "textarea", "file"].includes(f.type));
  const set = (next: string[]) => updateLayout(def.key, (l) => ({ ...l, columns: next }));
  const move = (k: string, d: number) => {
    const i = cols.indexOf(k);
    const j = i + d;
    if (i < 0 || j < 0 || j >= cols.length) return;
    const n = [...cols];
    [n[i], n[j]] = [n[j], n[i]];
    set(n);
  };
  return (
    <div className="popover cols-pop" ref={ref}>
      <div className="row between" style={{ padding: "4px 6px 8px" }}>
        <b>Colonnes affichées</b>
        <button className="btn btn-xs btn-ghost" onClick={() => set(def.columns)}>
          Par défaut
        </button>
      </div>
      <div className="cols-list">
        {[...cols.map((k) => usable.find((f) => f.key === k)).filter((f): f is FieldDef => !!f), ...usable.filter((f) => !cols.includes(f.key))].map((f) => {
          const on = cols.includes(f.key);
          return (
            <div key={f.key} className={`cols-item ${on ? "on" : ""}`}>
              <label className="row gap-6 grow">
                <input type="checkbox" checked={on} disabled={on && cols.length < 2} onChange={() => set(on ? cols.filter((k) => k !== f.key) : [...cols, f.key])} />
                <span className="ellipsis">{f.label}</span>
              </label>
              {on && (
                <>
                  <button className="btn btn-xs btn-ghost btn-icon" onClick={() => move(f.key, -1)} aria-label="Monter">
                    <Icon name="arrow-up" size={12} />
                  </button>
                  <button className="btn btn-xs btn-ghost btn-icon" onClick={() => move(f.key, 1)} aria-label="Descendre">
                    <Icon name="arrow-down" size={12} />
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
