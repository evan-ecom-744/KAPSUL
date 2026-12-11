"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { CollectionDef, DBView, FieldDef, Rec } from "@/lib/types";
import { displayStatus, fieldOf, newRecordLabel, statusOptions } from "@/lib/schema";
import { useList, useView } from "@/lib/store";
import { LINE_MAP, STATION_MAP, stationForPath } from "@/lib/lines";
import { invoiceRemaining, supplierInvoiceRemaining } from "@/lib/calc";
import { money, norm, todayISO } from "@/lib/format";
import { inPeriod, periodRange, PERIOD_OPTIONS } from "@/lib/periods";
import { recordTitle } from "@/lib/coerce";
import { Empty, PageHead, StatusBadge, lineStyle } from "../bits";
import { FieldValue, plainValue } from "../fields/FieldValue";
import LineBar from "../LineBar";
import Icon from "../Icon";
import Kanban from "./Kanban";

const MONEY_TYPES = new Set(["money"]);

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

function downloadCSV(filename: string, rows: string[][]) {
  const csv = rows.map((r) => r.map((c) => (/[;"\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(";")).join("\r\n");
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export default function ListView({ def }: { def: CollectionDef }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const view = useView();
  const all = useList(def.key);
  const station = stationForPath(pathname, params) || STATION_MAP[def.key];
  const line = LINE_MAP[def.line];

  const statut = params.get("statut");
  const periode = params.get("periode");
  const sens = params.get("sens");
  const vue = params.get("vue") || (def.kanban && ["opportunites", "taches", "candidats", "sav"].includes(def.key) ? "kanban" : "table");
  const [q, setQ] = useState(params.get("q") || "");
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>(def.defaultSort || (def.dateField ? { key: def.dateField, dir: "desc" } : { key: def.columns[0], dir: "asc" }));
  const [limit, setLimit] = useState(150);

  const relFilters = def.fields.filter((f) => f.type === "relation" && params.get(f.key));
  const range = periodRange(periode);

  const setParam = (k: string, v: string | null) => {
    const p = new URLSearchParams(params.toString());
    if (v === null || v === "") p.delete(k);
    else p.set(k, v);
    const s = p.toString();
    router.replace(`${pathname}${s ? `?${s}` : ""}`, { scroll: false });
  };

  // Base : filtres non-statut (pour compter par statut)
  const base = useMemo(() => {
    const n = norm(q);
    return all.filter((r) => {
      if (sens && def.key === "paiements" && r.direction !== sens) return false;
      for (const f of relFilters) if (r[f.key] !== params.get(f.key)) return false;
      if (range && def.dateField && !inPeriod(r[def.dateField], range)) return false;
      if (n) {
        const hay = norm(
          [def.title(r, view), def.subtitle?.(r, view), r.number, r.ref, r.email, r.city, r.label, r.reference, r.supplierRef].filter(Boolean).join(" "),
        );
        if (!n.split(/\s+/).every((t) => hay.includes(t))) return false;
      }
      return true;
    });
  }, [all, q, sens, relFilters, params, range, def, view]);

  const rows = useMemo(() => (statut ? base.filter((r) => matchesStatus(def, r, view, statut)) : base), [base, statut, def, view]);

  const cols = def.columns.map((k) => ({ key: k, f: fieldOf(def, k) }));
  const sorted = useMemo(() => {
    const f = fieldOf(def, sort.key);
    const val = (r: Rec) => {
      const v = cellValue(sort.key, f, r, view);
      if (f?.type === "relation") return norm(recordTitle(f.relation!, view.get(f.relation!, v as string), view));
      if (f?.type === "select") return f.options?.findIndex((o) => String(o.value) === String(v)) ?? 0;
      return v;
    };
    const withVals = rows.map((r) => ({ r, v: val(r) }));
    withVals.sort((a, b) => {
      const x = a.v,
        y = b.v;
      let c = 0;
      if (x === undefined || x === null || x === "") c = 1;
      else if (y === undefined || y === null || y === "") c = -1;
      else if (typeof x === "number" && typeof y === "number") c = x - y;
      else c = String(x).localeCompare(String(y), "fr", { numeric: true });
      if (x === undefined || x === null || x === "" || y === undefined || y === null || y === "") return c;
      return sort.dir === "asc" ? c : -c;
    });
    return withVals.map((w) => w.r);
  }, [rows, sort, def, view]);

  // Compteurs par statut
  const chips = useMemo(() => {
    if (!def.statusField) return [];
    const opts = statusOptions(def);
    const out = opts.map((o) => ({ value: o.value, label: o.label, n: base.filter((r) => r[def.statusField!] === o.value).length }));
    if (def.key === "factures" || def.key === "factures-fournisseurs" || def.key === "taches") {
      const late = base.filter((r) => displayStatus(def, r, view)?.value === "retard").length;
      out.unshift({ value: "retard", label: def.key === "factures-fournisseurs" ? "Échues" : "En retard", n: late });
    }
    return out.filter((c) => c.n > 0 || c.value === statut);
  }, [base, def, view, statut]);

  const totals = cols.map((c) => (c.f && MONEY_TYPES.has(c.f.type) ? sorted.reduce((s, r) => s + (def.key === "paiements" && r.direction === "sortie" ? -1 : 1) * (Number(cellValue(c.key, c.f, r, view)) || 0), 0) : null));
  const hasTotals = totals.some((t) => t !== null);

  const exportCSV = () => {
    const allCols = def.fields.filter((f) => !["lines", "components"].includes(f.type));
    const head = allCols.map((f) => f.label);
    const body = sorted.map((r) =>
      allCols.map((f) => {
        const v = cellValue(f.key, f, r, view);
        if (typeof v === "number") return String(v).replace(".", ",");
        return plainValue(f, v, view);
      }),
    );
    downloadCSV(`${def.key}-${todayISO()}.csv`, [head, ...body]);
  };

  const createHref = (() => {
    const p = new URLSearchParams();
    for (const f of relFilters) p.set(f.key, params.get(f.key)!);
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

  return (
    <div style={lineStyle(def.line)}>
      <PageHead
        line={def.line}
        eyebrow={
          <>
            Ligne {line.code} · {line.name}
          </>
        }
        title={title}
        subtitle={station?.description || def.description}
        actions={
          <>
            <button className="btn" onClick={exportCSV} title="Exporter en CSV (Excel)">
              <Icon name="download" size={15} /> Exporter
            </button>
            {!def.noCreate && (
              <Link href={createHref} className="btn btn-line">
                <Icon name="plus" size={15} /> {newRecordLabel(def)}
              </Link>
            )}
          </>
        }
      />
      <LineBar line={def.line} here={station?.key} />

      <div className="toolbar">
        <div className="search-mini">
          <Icon name="search" size={15} />
          <input className="input" placeholder={`Filtrer ${def.label.toLowerCase()}…`} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {def.dateField && (
          <select className="select" style={{ width: "auto", borderRadius: 999, background: "var(--card)" }} value={periode || ""} onChange={(e) => setParam("periode", e.target.value || null)}>
            <option value="">Toutes les dates</option>
            {PERIOD_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        )}
        <div className="grow" />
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
            Tous <span className="n">{base.length}</span>
          </button>
          {statut === "ouvert" && (
            <button className="chip on" onClick={() => setParam("statut", null)}>
              À régler <span className="n">{rows.length}</span>
            </button>
          )}
          {chips.map((c) => (
            <button key={c.value} className={`chip ${statut === c.value ? "on" : ""}`} onClick={() => setParam("statut", statut === c.value ? null : c.value)}>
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

      {vue === "kanban" && def.kanban ? (
        <Kanban def={def} rows={sorted} />
      ) : (
        <div className="card">
          {sorted.length === 0 ? (
            <Empty
              line={def.line}
              title={all.length ? "Aucun résultat" : "Terminus : rien ici pour l'instant"}
              text={all.length ? "Aucune fiche ne correspond à ces filtres." : `Créez ${def.feminine ? "votre première" : "votre premier"} ${def.singular} ou déposez un fichier : l'IA s'occupe de l'import.`}
              action={
                <div className="row">
                  {!def.noCreate && (
                    <Link href={createHref} className="btn btn-line">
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
                    {cols.map((c) => {
                      const numeric = c.f && ["money", "number", "percent", "hours"].includes(c.f.type);
                      return (
                        <th
                          key={c.key}
                          className={`sortable ${numeric ? "num" : ""}`}
                          onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key && s.dir === "asc" ? "desc" : "asc" }))}
                          aria-sort={sort.key === c.key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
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
                    <tr key={r.id} onClick={() => router.push(`/${def.key}/${r.id}`)}>
                      {cols.map((c, i) => {
                        const numeric = c.f && ["money", "number", "percent", "hours"].includes(c.f.type);
                        if (c.key === def.statusField)
                          return (
                            <td key={c.key}>
                              <StatusBadge opt={displayStatus(def, r, view)} />
                            </td>
                          );
                        if (def.key === "paiements" && c.key === "direction")
                          return (
                            <td key={c.key}>
                              <span className={r.direction === "sortie" ? "neg" : "pos"} style={{ fontWeight: 650 }}>
                                {r.direction === "sortie" ? "↘ Sortie" : "↗ Entrée"}
                              </span>
                            </td>
                          );
                        const v = cellValue(c.key, c.f, r, view);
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
                      {cols.map((c, i) => (
                        <td key={c.key} className={totals[i] !== null ? "num" : ""}>
                          {i === 0 ? `${sorted.length} ligne${sorted.length > 1 ? "s" : ""}` : totals[i] !== null ? money(totals[i]) : ""}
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
      )}
    </div>
  );
}
