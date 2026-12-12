"use client";
// Export Excel (.xlsx) : listes, fiches, classeur complet, données des visuels.
// La bibliothèque est chargée à la demande pour garder l'application légère.
import type { CollectionDef, DBView, FieldDef, Rec } from "./types";
import { COLLECTIONS } from "./schema";
import { todayISO } from "./format";
import { effectiveFields } from "./custom";
import { plainValue } from "@/components/fields/FieldValue";

type Cell = { value?: string | number | boolean | Date; type?: unknown; format?: string; fontWeight?: "bold"; backgroundColor?: string; textColor?: string } | null;
export interface SheetSpec {
  name: string;
  head: string[];
  rows: (string | number | boolean | Date | null | undefined)[][];
  formats?: (string | undefined)[];
}

const MONEY_FMT = '#,##0.00 "€"';
const NUM_FMT = "#,##0.##";

function safeSheetName(s: string, used: Set<string>): string {
  let n = s.replace(/[\\/?*[\]:]/g, " ").slice(0, 31).trim() || "Feuille";
  let i = 2;
  while (used.has(n.toLowerCase())) n = `${n.slice(0, 28)} ${i++}`;
  used.add(n.toLowerCase());
  return n;
}

export async function downloadWorkbook(fileName: string, sheets: SheetSpec[]): Promise<void> {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const used = new Set<string>();
  const specs = sheets.map((s) => {
    const header: Cell[] = s.head.map((h) => ({ value: h, fontWeight: "bold", backgroundColor: "#EDE7FB", textColor: "#2A1B5C" }));
    const body: Cell[][] = s.rows.map((r) =>
      r.map((v, i) => {
        if (v === null || v === undefined || v === "") return null;
        if (v instanceof Date) return { value: v, type: Date, format: "dd/mm/yyyy" };
        if (typeof v === "number") return { value: v, type: Number, format: s.formats?.[i] || NUM_FMT };
        if (typeof v === "boolean") return { value: v ? "Oui" : "Non", type: String };
        return { value: String(v), type: String };
      }),
    );
    const widths = s.head.map((h, i) => {
      const max = Math.max(h.length, ...s.rows.slice(0, 200).map((r) => String(r[i] ?? "").length));
      return { width: Math.min(48, Math.max(10, max + 2)) };
    });
    return { data: [header, ...body], sheet: safeSheetName(s.name, used), columns: widths, stickyRowsCount: 1 };
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (writeXlsxFile as any)(specs).toFile(fileName.endsWith(".xlsx") ? fileName : `${fileName}.xlsx`);
}

function cellFor(f: FieldDef, r: Rec, view: DBView): string | number | Date | null {
  const v = f.compute ? f.compute(r, view) : r[f.key];
  if (v === null || v === undefined || v === "") return null;
  if (["money", "number", "percent", "hours", "rating"].includes(f.type)) {
    const n = Number(v);
    return isFinite(n) ? n : null;
  }
  if (f.type === "date" && typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) {
    const d = new Date(v.slice(0, 10) + "T12:00:00");
    return isNaN(d.getTime()) ? v : d;
  }
  return plainValue(f, v, view);
}

const fmtFor = (f: FieldDef) => (f.type === "money" ? MONEY_FMT : f.type === "percent" ? '0.0" %"' : undefined);

/** Feuille d'une collection (toutes les colonnes utiles, champs personnalisés compris). */
export function collectionSheet(def: CollectionDef, rows: Rec[], view: DBView, keys?: string[]): SheetSpec {
  const all = effectiveFields(def).filter((f) => !["lines", "components"].includes(f.type));
  const fields = keys ? keys.map((k) => all.find((f) => f.key === k)).filter((f): f is FieldDef => !!f) : all;
  return {
    name: def.label,
    head: fields.map((f) => f.label),
    rows: rows.map((r) => fields.map((f) => cellFor(f, r, view))),
    formats: fields.map(fmtFor),
  };
}

/** Lignes de documents (factures, devis…) à plat. */
export function linesSheet(def: CollectionDef, rows: Rec[], view: DBView): SheetSpec | null {
  if (!def.fields.some((f) => f.type === "lines")) return null;
  const out: SheetSpec["rows"] = [];
  for (const r of rows) {
    for (const l of (r.lines as Rec[] | undefined) || []) {
      const qty = Number(l.qty) || 0;
      const price = Number(l.price) || 0;
      const ht = Math.round(qty * price * (1 - (Number(l.discount) || 0) / 100) * 100) / 100;
      out.push([def.title(r, view), r.date ? new Date(String(r.date) + "T12:00:00") : null, l.label, qty, l.unit || "", price, Number(l.discount) || 0, Number(l.vat) || 0, ht]);
    }
  }
  return {
    name: `${def.label} - lignes`,
    head: ["Document", "Date", "Désignation", "Quantité", "Unité", "Prix unitaire HT", "Remise %", "TVA %", "Total HT"],
    rows: out,
    formats: [undefined, undefined, undefined, NUM_FMT, undefined, MONEY_FMT, NUM_FMT, NUM_FMT, MONEY_FMT],
  };
}

export async function exportCollection(def: CollectionDef, rows: Rec[], view: DBView, keys?: string[]): Promise<void> {
  const sheets = [collectionSheet(def, rows, view, keys)];
  const ls = linesSheet(def, rows, view);
  if (ls && ls.rows.length) sheets.push(ls);
  await downloadWorkbook(`${def.key}-${todayISO()}`, sheets);
}

/** Classeur complet : une feuille par module. */
export async function exportEverything(view: DBView, companyName: string): Promise<void> {
  const sheets: SheetSpec[] = [];
  for (const def of COLLECTIONS) {
    const rows = view.list(def.key);
    if (!rows.length) continue;
    sheets.push(collectionSheet(def, rows, view));
    const ls = linesSheet(def, rows, view);
    if (ls && ls.rows.length) sheets.push(ls);
  }
  const slug = (companyName || "entreprise").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  await downloadWorkbook(`${slug}-donnees-${todayISO()}`, sheets);
}
