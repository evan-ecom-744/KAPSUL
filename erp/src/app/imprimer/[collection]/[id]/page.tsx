"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect } from "react";
import type { DocLine } from "@/lib/types";
import { getCollection } from "@/lib/schema";
import { useDB, useRecord, useView } from "@/lib/store";
import { docTotals, lineTotal } from "@/lib/calc";
import { fdate, money, num } from "@/lib/format";
import { NATURE_OPTIONS, PAYMENT_METHODS } from "@/lib/options";
import { lineStyle } from "@/components/bits";
import Icon from "@/components/Icon";

/** Vue A4 imprimable (Imprimer → « Enregistrer en PDF ») avec les mentions légales françaises. */
export default function PrintPage() {
  const { collection, id } = useParams<{ collection: string; id: string }>();
  const def = getCollection(collection);
  const rec = useRecord(collection, id);
  const view = useView();
  const s = useDB((st) => st.settings);

  useEffect(() => {
    if (rec && def) document.title = `${def.document?.printTitle ?? def.singular} ${rec.number ?? ""}`;
  }, [rec, def]);

  if (!def || !rec || !def.document) {
    return (
      <div className="print-toolbar">
        <p>Document introuvable.</p>
        <Link href="/" className="btn">
          Retour
        </Link>
      </div>
    );
  }

  const c = s.company;
  const isSale = def.document.partner === "client";
  const partner = view.get(isSale ? "clients" : "fournisseurs", rec[def.document.partnerField]);
  const lines = (rec.lines || []) as DocLine[];
  const t = docTotals(lines);
  const showPrices = def.key !== "livraisons" && def.key !== "receptions";
  const hasDiscount = lines.some((l) => Number(l.discount) > 0);
  const isInvoice = def.key === "factures" || def.key === "avoirs";
  const origin = rec.origin as { number?: string; collection?: string } | undefined;
  const facture = def.key === "avoirs" && rec.facture ? view.get("factures", rec.facture) : undefined;
  const legalLine = [c.name, c.legalForm, c.capital && `au capital de ${c.capital}`, c.rcs, c.siren && `SIREN ${c.siren}`, c.siret && `SIRET ${c.siret}`, c.naf && `NAF ${c.naf}`, c.tva && `TVA ${c.tva}`]
    .filter(Boolean)
    .join(" · ");

  return (
    <div style={{ ...lineStyle(def.line), background: "#e9e6de", minHeight: "100vh", padding: "1px 12px 40px" }}>
      <div className="print-toolbar no-print">
        <Link href={`/${collection}/${id}`} className="btn">
          <Icon name="chevron-left" size={15} /> Retour à la fiche
        </Link>
        <span className="grow" />
        <span className="muted small">Astuce : choisissez « Enregistrer au format PDF » dans la fenêtre d&apos;impression.</span>
        <button className="btn btn-primary" onClick={() => window.print()}>
          <Icon name="printer" size={15} /> Imprimer / PDF
        </button>
      </div>
      <article className="print-page">
        <div className="print-band" />
        <header className="row between start" style={{ gap: 30 }}>
          <div>
            <div style={{ fontFamily: "var(--f-display)", fontWeight: 800, fontSize: 24, letterSpacing: "-0.02em" }}>{c.name || "Votre entreprise"}</div>
            <div style={{ marginTop: 6, lineHeight: 1.5 }}>
              {c.address && <div>{c.address}</div>}
              {(c.zip || c.city) && (
                <div>
                  {c.zip} {c.city}
                </div>
              )}
              {c.phone && <div>{c.phone}</div>}
              {c.email && <div>{c.email}</div>}
              {c.siren && <div>SIREN {c.siren}</div>}
              {c.tva && <div>TVA {c.tva}</div>}
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontFamily: "var(--f-display)", fontWeight: 800, fontSize: 30, textTransform: "uppercase", letterSpacing: "-0.02em" }}>{def.document.printTitle}</div>
            <div className="mono" style={{ fontSize: 14, marginTop: 4 }}>
              N° {rec.number}
            </div>
            <div style={{ marginTop: 10, lineHeight: 1.6 }}>
              <div>Date : {fdate(rec.date)}</div>
              {def.document.dueField && rec[def.document.dueField] && (
                <div>
                  {def.document.dueLabel} : <strong>{fdate(rec[def.document.dueField])}</strong>
                </div>
              )}
              {origin?.number && <div>Réf. : {origin.number}</div>}
              {facture && <div>Facture d&apos;origine : {facture.number}</div>}
              {rec.supplierRef && <div>Réf. fournisseur : {rec.supplierRef}</div>}
            </div>
          </div>
        </header>

        {partner && (
          <section style={{ marginTop: 26, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
            <div />
            <div style={{ border: "1px solid #ddd", borderRadius: 10, padding: "12px 14px", lineHeight: 1.55 }}>
              <div className="tiny upper" style={{ color: "#777", fontWeight: 700 }}>
                {isSale ? "Client" : "Fournisseur"}
              </div>
              <div style={{ fontWeight: 700, fontSize: 14 }}>{partner.name}</div>
              {partner.contact && <div>À l&apos;attention de {partner.contact}</div>}
              {partner.address && <div>{partner.address}</div>}
              {(partner.zip || partner.city) && (
                <div>
                  {partner.zip} {partner.city}
                </div>
              )}
              {partner.siren && <div>SIREN {partner.siren}</div>}
              {partner.tva && <div>TVA {partner.tva}</div>}
            </div>
          </section>
        )}

        {isInvoice && (
          <section className="small" style={{ marginTop: 16, display: "flex", gap: 22, flexWrap: "wrap", color: "#444" }}>
            {rec.nature && <span>Nature de l&apos;opération : {NATURE_OPTIONS.find((o) => o.value === rec.nature)?.label}</span>}
            {rec.paymentMethod && <span>Règlement : {PAYMENT_METHODS.find((o) => o.value === rec.paymentMethod)?.label}</span>}
            {rec.deliveryAddress && <span>Livraison : {rec.deliveryAddress}</span>}
          </section>
        )}

        <table className="print-table">
          <thead>
            <tr>
              <th>Désignation</th>
              <th style={{ textAlign: "right" }}>Qté</th>
              {showPrices && <th style={{ textAlign: "right" }}>PU HT</th>}
              {showPrices && hasDiscount && <th style={{ textAlign: "right" }}>Remise</th>}
              {showPrices && <th style={{ textAlign: "right" }}>TVA</th>}
              {showPrices && <th style={{ textAlign: "right" }}>Total HT</th>}
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.id}>
                <td>{l.label}</td>
                <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                  {num(l.qty)} {l.unit && l.unit !== "u" ? l.unit : ""}
                </td>
                {showPrices && <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{money(l.price)}</td>}
                {showPrices && hasDiscount && <td style={{ textAlign: "right" }}>{l.discount ? `${num(l.discount)} %` : ""}</td>}
                {showPrices && <td style={{ textAlign: "right" }}>{num(l.vat)} %</td>}
                {showPrices && <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{money(lineTotal(l))}</td>}
              </tr>
            ))}
          </tbody>
        </table>

        {showPrices && (
          <section style={{ display: "flex", justifyContent: "flex-end", marginTop: 16 }}>
            <div style={{ width: 300, display: "grid", gridTemplateColumns: "1fr auto", gap: "5px 16px" }}>
              <span>Total HT</span>
              <span style={{ textAlign: "right" }}>{money(t.ht)}</span>
              {t.byRate.map((r) => (
                <FragmentRow key={r.rate} a={`TVA ${num(r.rate)} % (base ${money(r.base)})`} b={money(r.tax)} />
              ))}
              <span style={{ fontWeight: 800, fontSize: 16, borderTop: "1.5px solid #111", paddingTop: 6 }}>Total TTC</span>
              <span style={{ fontWeight: 800, fontSize: 16, borderTop: "1.5px solid #111", paddingTop: 6, textAlign: "right" }}>{money(t.ttc)}</span>
            </div>
          </section>
        )}

        {rec.notes && <p style={{ marginTop: 22, whiteSpace: "pre-wrap" }}>{rec.notes}</p>}

        <footer className="print-legal">
          {isInvoice && isSale && (
            <>
              {s.invoice.vatExempt && <div>TVA non applicable, art. 293 B du CGI.</div>}
              {s.invoice.vatOnDebits && <div>Option pour le paiement de la taxe d&apos;après les débits.</div>}
              {def.key === "factures" && (
                <>
                  <div>
                    Paiement à réception{rec.dueDate ? ` et au plus tard le ${fdate(rec.dueDate)}` : ""}. Pas d&apos;escompte pour paiement anticipé.
                  </div>
                  <div>{s.invoice.latePenalty}. Indemnité forfaitaire pour frais de recouvrement en cas de retard : 40 € (art. L441-10 du Code de commerce).</div>
                </>
              )}
              {c.iban && (
                <div>
                  Coordonnées bancaires : {c.bank ? `${c.bank} · ` : ""}IBAN {c.iban}
                  {c.bic ? ` · BIC ${c.bic}` : ""}
                </div>
              )}
            </>
          )}
          {def.key === "devis" && <div>Devis valable jusqu&apos;au {fdate(rec.validUntil)}. Bon pour accord : date, signature et cachet du client.</div>}
          {s.invoice.footer && <div style={{ marginTop: 6 }}>{s.invoice.footer}</div>}
          <div style={{ marginTop: 6 }}>{legalLine}</div>
        </footer>
      </article>
    </div>
  );
}

function FragmentRow({ a, b }: { a: string; b: string }) {
  return (
    <>
      <span style={{ color: "#555" }}>{a}</span>
      <span style={{ textAlign: "right" }}>{b}</span>
    </>
  );
}
