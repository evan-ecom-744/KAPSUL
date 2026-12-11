"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { DocLine, Rec } from "@/lib/types";
import { docTotals, lineTotal, newLine, stockMap } from "@/lib/calc";
import { money, norm, num, round2 } from "@/lib/format";
import { UNIT_OPTIONS, VAT_OPTIONS } from "@/lib/options";
import { useList, useSettings, useView } from "@/lib/store";
import Icon from "../Icon";
import { NumberInput } from "./FieldInput";

/** Désignation libre + suggestions du catalogue (un seul champ, comme on l'écrirait sur papier). */
function ArticleLabel({
  line,
  readOnly,
  onText,
  onPick,
  priceSource,
}: {
  line: DocLine;
  readOnly?: boolean;
  onText: (t: string) => void;
  onPick: (a: Rec) => void;
  priceSource: "salePrice" | "purchasePrice";
}) {
  const articles = useList("articles");
  const mouvements = useList("mouvements");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const matches = useMemo(() => {
    if (!open) return [];
    const n = norm(line.label);
    const linked = line.articleId && articles.find((a) => a.id === line.articleId)?.name === line.label;
    return articles
      .filter((a) => a.active !== false && (!n || linked || norm(`${a.name} ${a.ref ?? ""} ${a.category ?? ""}`).includes(n)))
      .slice(0, 12);
  }, [open, line.label, line.articleId, articles]);
  const stock = useMemo(() => (open ? stockMap(mouvements) : null), [open, mouvements]);

  return (
    <div className="combo" ref={box}>
      <div className="combo-value">
        <input
          className="input"
          value={line.label}
          readOnly={readOnly}
          placeholder="Article du catalogue ou texte libre…"
          onFocus={() => !readOnly && (setOpen(true), setActive(0))}
          onChange={(e) => {
            onText(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (!open || !matches.length) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, matches.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              onPick(matches[active]);
              setOpen(false);
            } else if (e.key === "Escape" || e.key === "Tab") setOpen(false);
          }}
        />
        {line.articleId && (
          <div className="combo-tools">
            <Link className="btn" href={`/articles/${line.articleId}`} title="Fiche article" tabIndex={-1}>
              <Icon name="package" size={13} />
            </Link>
          </div>
        )}
      </div>
      {open && matches.length > 0 && (
        <div className="combo-menu" style={{ minWidth: 340 }}>
          <div className="cmd-group" style={{ padding: "4px 8px" }}>
            Catalogue
          </div>
          {matches.map((a, i) => (
            <button
              key={a.id}
              type="button"
              className={`combo-item ${i === active ? "active" : ""}`}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onPick(a);
                setOpen(false);
              }}
            >
              <span className="ellipsis">{a.name}</span>
              <span className="sub">
                {money(a[priceSource])}
                {a.type !== "service" && stock ? ` · stock ${num(stock.get(a.id) ?? 0)}` : ""}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Éditeur de lignes de document (devis, factures…) ou de composants (nomenclature). */
export default function LinesEditor({
  value,
  onChange,
  mode = "lines",
  priceSource = "salePrice",
  readOnly,
}: {
  value: DocLine[];
  onChange: (v: DocLine[]) => void;
  mode?: "lines" | "components";
  priceSource?: "salePrice" | "purchasePrice";
  readOnly?: boolean;
}) {
  const settings = useSettings();
  const view = useView();
  const lines = Array.isArray(value) ? value : [];
  const defaultVat = settings.invoice.vatExempt ? 0 : settings.invoice.defaultVat;
  const isComp = mode === "components";
  const hasDiscount = lines.some((l) => Number(l.discount) > 0);
  const [showDiscount, setShowDiscount] = useState(hasDiscount);
  const discountCol = !isComp && (showDiscount || hasDiscount);

  const patch = (id: string, p: Partial<DocLine>) => onChange(lines.map((l) => (l.id === id ? { ...l, ...p } : l)));
  const remove = (id: string) => onChange(lines.filter((l) => l.id !== id));
  const add = () => onChange([...lines, newLine({ vat: defaultVat, price: 0, qty: 1 })]);

  const t = docTotals(lines);
  const compCost = isComp ? round2(lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(view.get("articles", l.articleId)?.purchasePrice) || 0), 0)) : 0;

  return (
    <div>
      <div style={{ overflowX: "auto", overflowY: "visible" }}>
        <table className="table lines-table compact" style={{ tableLayout: "fixed", minWidth: isComp ? 520 : 640 }}>
          <colgroup>
            <col />
            <col style={{ width: 132 }} />
            {!isComp && <col style={{ width: 100 }} />}
            {discountCol && <col style={{ width: 70 }} />}
            {!isComp && <col style={{ width: 78 }} />}
            <col style={{ width: 98 }} />
            {!readOnly && <col style={{ width: 38 }} />}
          </colgroup>
          <thead>
            <tr>
              <th>{isComp ? "Composant" : "Désignation"}</th>
              <th>Quantité</th>
              {!isComp && <th className="num">PU HT</th>}
              {discountCol && <th className="num">Rem. %</th>}
              {!isComp && <th>TVA</th>}
              <th className="num">{isComp ? "Coût" : "Total HT"}</th>
              {!readOnly && <th />}
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const art = view.get("articles", l.articleId);
              return (
                <tr key={l.id}>
                  <td>
                    <ArticleLabel
                      line={l}
                      readOnly={readOnly}
                      priceSource={priceSource}
                      onText={(txt) => patch(l.id, { label: txt })}
                      onPick={(a) =>
                        patch(l.id, {
                          articleId: a.id,
                          label: a.name,
                          unit: a.unit || "u",
                          price: isComp ? 0 : Number(a[priceSource]) || 0,
                          vat: settings.invoice.vatExempt ? 0 : a.vat !== undefined ? Number(a.vat) : defaultVat,
                        })
                      }
                    />
                  </td>
                  <td>
                    <div className="row gap-4">
                      <NumberInput value={l.qty} readOnly={readOnly} onChange={(v) => patch(l.id, { qty: v ?? 0 })} />
                      <select className="select" style={{ width: 58, padding: "0 18px 0 6px", backgroundPosition: "calc(100% - 11px) 15px, calc(100% - 6px) 15px" }} value={l.unit || "u"} disabled={readOnly} onChange={(e) => patch(l.id, { unit: e.target.value })} aria-label="Unité">
                        {UNIT_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.value}
                          </option>
                        ))}
                      </select>
                    </div>
                  </td>
                  {!isComp && (
                    <td>
                      <NumberInput value={l.price} readOnly={readOnly} onChange={(v) => patch(l.id, { price: v ?? 0 })} />
                    </td>
                  )}
                  {discountCol && (
                    <td>
                      <NumberInput value={l.discount || undefined} placeholder="0" readOnly={readOnly} onChange={(v) => patch(l.id, { discount: v ?? 0 })} />
                    </td>
                  )}
                  {!isComp && (
                    <td>
                      <select className="select" style={{ padding: "0 20px 0 8px" }} value={String(l.vat ?? 0)} disabled={readOnly} onChange={(e) => patch(l.id, { vat: Number(e.target.value) })} aria-label="Taux de TVA">
                        {VAT_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </td>
                  )}
                  <td className="num strong">{isComp ? money((Number(l.qty) || 0) * (Number(art?.purchasePrice) || 0)) : money(lineTotal(l))}</td>
                  {!readOnly && (
                    <td>
                      <button type="button" className="btn btn-ghost btn-icon btn-sm" title="Supprimer la ligne" onClick={() => remove(l.id)}>
                        <Icon name="trash" size={13} />
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="row between start wrap" style={{ marginTop: 10 }}>
        {!readOnly ? (
          <div className="row gap-6">
            <button type="button" className="btn btn-sm" onClick={add}>
              <Icon name="plus" size={14} /> Ajouter une ligne
            </button>
            {!isComp && !hasDiscount && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowDiscount((s) => !s)}>
                <Icon name="percent" size={13} /> {showDiscount ? "Masquer la remise" : "Remise"}
              </button>
            )}
          </div>
        ) : (
          <span />
        )}
        {isComp ? (
          <div className="totals">
            <span className="muted">Coût matière (quantité de référence)</span>
            <span className="num strong">{money(compCost)}</span>
          </div>
        ) : (
          lines.length > 0 && (
            <div className="totals">
              <span className="muted">Total HT</span>
              <span className="num">{money(t.ht)}</span>
              {t.byRate
                .filter((r) => r.tax > 0)
                .map((r) => (
                  <FragmentRow key={r.rate} label={`TVA ${num(r.rate)} % sur ${money(r.base)}`} value={money(r.tax)} />
                ))}
              <span className="grand">Total TTC</span>
              <span className="grand num">{money(t.ttc)}</span>
            </div>
          )
        )}
      </div>
    </div>
  );
}

function FragmentRow({ label, value }: { label: string; value: string }) {
  return (
    <>
      <span className="muted">{label}</span>
      <span className="num">{value}</span>
    </>
  );
}
