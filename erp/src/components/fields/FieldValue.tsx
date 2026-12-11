"use client";
import Link from "next/link";
import type { DBView, FieldDef } from "@/lib/types";
import { fdate, money, num, pct } from "@/lib/format";
import { recordTitle } from "@/lib/coerce";
import { Stars } from "./FieldInput";

/** Texte brut d'une valeur (export CSV, tri). */
export function plainValue(f: FieldDef | undefined, v: unknown, view: DBView): string {
  if (v === undefined || v === null || v === "") return "";
  if (!f) return String(v);
  switch (f.type) {
    case "select":
      return f.options?.find((o) => String(o.value) === String(v))?.label ?? String(v);
    case "relation":
      return recordTitle(f.relation!, view.get(f.relation!, v as string), view);
    case "boolean":
      return v ? "Oui" : "Non";
    case "tags":
      return Array.isArray(v) ? v.join(", ") : String(v);
    case "lines":
    case "components":
      return Array.isArray(v) ? `${v.length} ligne(s)` : "";
    default:
      return String(v);
  }
}

/** Affichage formaté d'une valeur dans une cellule. */
export function FieldValue({ f, v, view, link = false }: { f: FieldDef | undefined; v: unknown; view: DBView; link?: boolean }) {
  if (v === undefined || v === null || v === "" || (typeof v === "number" && isNaN(v))) return <span className="faint">—</span>;
  if (!f) return <>{String(v)}</>;
  switch (f.type) {
    case "money":
      return <span className="num">{money(v)}</span>;
    case "percent":
      return <span className="num">{pct(v)}</span>;
    case "number":
      return <span className="num">{num(v)}</span>;
    case "hours":
      return <span className="num">{num(v)} h</span>;
    case "date":
      return <span className="num">{fdate(v)}</span>;
    case "rating":
      return <Stars value={Number(v) || 0} />;
    case "boolean":
      return <span>{v ? "Oui" : "—"}</span>;
    case "relation": {
      const r = view.get(f.relation!, v as string);
      const t = recordTitle(f.relation!, r, view);
      if (!r) return <span className="faint">—</span>;
      return link ? (
        <Link href={`/${f.relation}/${r.id}`} onClick={(e) => e.stopPropagation()} style={{ textDecoration: "underline", textDecorationColor: "var(--hair)", textUnderlineOffset: 3 }}>
          {t}
        </Link>
      ) : (
        <>{t}</>
      );
    }
    case "tags":
      return (
        <span className="row gap-4">
          {(Array.isArray(v) ? v : [v]).slice(0, 3).map((t) => (
            <span key={String(t)} className="tag">
              {String(t)}
            </span>
          ))}
        </span>
      );
    default:
      return <>{plainValue(f, v, view)}</>;
  }
}
