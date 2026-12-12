"use client";
// Aperçu rapide d'une fiche (tiroir à droite) : l'essentiel sans quitter la page.
import Link from "next/link";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useDB, useView } from "@/lib/store";
import { useActionCtx, useUI } from "@/lib/ui";
import { displayStatus, getCollection } from "@/lib/schema";
import { effectiveFields } from "@/lib/custom";
import { recordMenu } from "@/lib/menus";
import { backlinks } from "@/lib/links";
import { canWrite } from "@/lib/security";
import { money } from "@/lib/format";
import { FieldValue } from "./fields/FieldValue";
import { lineStyle, Pastille, StatusBadge } from "./bits";
import Icon from "./Icon";

export default function Peek() {
  const peek = useUI((s) => s.peek);
  const setPeek = useUI((s) => s.setPeek);
  const view = useView();
  const custom = useDB((s) => s.custom);
  const router = useRouter();
  const ctx = useActionCtx();
  useEffect(() => {
    if (!peek) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setPeek(null);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [peek, setPeek]);
  if (!peek) return null;
  const def = getCollection(peek.coll);
  const rec = def ? view.get(def.key, peek.id) : undefined;
  if (!def || !rec) return null;
  const fields = effectiveFields(def, custom).filter((f) => !f.hidden && f.type !== "lines" && f.type !== "components" && f.key !== def.statusField);
  const shown = fields
    .map((f) => ({ f, v: f.compute ? f.compute(rec, view) : rec[f.key] }))
    .filter((x) => x.v !== undefined && x.v !== null && x.v !== "" && !(Array.isArray(x.v) && !x.v.length))
    .slice(0, 12);
  const links = backlinks(def.key, rec, view).slice(0, 6);
  const actions = canWrite(def.line) ? (def.actions || []).filter((a) => !a.when || a.when(rec, view)).slice(0, 3) : [];
  const href = `/${def.key}/${rec.id}`;
  return (
    <>
      <div className="peek-veil" onClick={() => setPeek(null)} />
      <aside className="peek" style={lineStyle(def.line)} aria-label="Aperçu rapide">
        <div className="peek-head">
          <Pastille line={def.line} />
          <span className="grow" style={{ minWidth: 0 }}>
            <div className="tiny upper muted strong">{def.singular}</div>
            <div className="peek-title ellipsis">{def.title(rec, view)}</div>
          </span>
          <button className="btn btn-ghost btn-icon btn-sm" onClick={(e) => useUI.getState().openMenu(e.clientX, e.clientY, recordMenu(def, rec, ctx))} aria-label="Plus">
            <Icon name="more-v" size={15} />
          </button>
          <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setPeek(null)} aria-label="Fermer">
            <Icon name="x" size={16} />
          </button>
        </div>
        <div className="peek-body">
          <div className="row wrap gap-6">
            <StatusBadge opt={displayStatus(def, rec, view)} />
            {def.amountField && rec[def.amountField] !== undefined && <span className="peek-amount">{money(rec[def.amountField])}</span>}
          </div>
          {def.subtitle && <p className="muted small">{def.subtitle(rec, view)}</p>}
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
          {links.length > 0 && (
            <div className="peek-links">
              {links.map((l) => (
                <Link key={l.key} href={l.href} className="smart-btn" style={lineStyle(l.line)} onClick={() => setPeek(null)}>
                  <Icon name={l.icon} size={15} />
                  <span>
                    <b>{l.count}</b> {l.label}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>
        <div className="peek-foot">
          {actions.map((a) => (
            <button key={a.key} className="btn btn-sm" onClick={() => void a.run(rec, ctx)}>
              <Icon name={a.icon} size={14} /> {a.label}
            </button>
          ))}
          <button
            className="btn btn-sm btn-primary"
            style={{ marginLeft: "auto" }}
            onClick={() => {
              setPeek(null);
              router.push(href);
            }}
          >
            Ouvrir la fiche <Icon name="arrow-right" size={14} />
          </button>
        </div>
      </aside>
    </>
  );
}
