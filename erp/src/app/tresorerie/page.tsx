"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useView } from "@/lib/store";
import { accountBalance } from "@/lib/insights";
import { invoiceRemaining, supplierInvoiceRemaining } from "@/lib/calc";
import { addDays, fdate, lastMonths, money, monthLabel, monthShort, round2, todayISO, ym } from "@/lib/format";
import { CASH_CATEGORIES } from "@/lib/options";
import { Card, PageHead, lineStyle, Badge } from "@/components/bits";
import { BarChart, ChartCard, LineChart, HBars } from "@/components/charts/Charts";
import LineBar from "@/components/LineBar";
import Icon from "@/components/Icon";

const IN = "#2E5BFF";
const OUT = "#FF4D1C";

export default function TresoreriePage() {
  const view = useView();
  const T = todayISO();
  const [horizon, setHorizon] = useState(60);
  const accounts = view.list("comptes");
  const pays = view.list("paiements");
  const total = accounts.reduce((s, a) => s + accountBalance(view, a.id), 0);

  const flows = useMemo(
    () =>
      lastMonths(12).map((m) => {
        const ps = pays.filter((p) => ym(p.date || "") === m);
        return {
          month: m,
          inflow: round2(ps.filter((p) => p.direction === "entree").reduce((s, p) => s + (Number(p.amount) || 0), 0)),
          outflow: round2(ps.filter((p) => p.direction === "sortie").reduce((s, p) => s + (Number(p.amount) || 0), 0)),
        };
      }),
    [pays],
  );

  // Prévisionnel : solde actuel + factures clients à encaisser − factures fournisseurs à payer, jour par jour
  const forecast = useMemo(() => {
    const events: { date: string; amount: number; label: string; href: string }[] = [];
    for (const f of view.list("factures")) {
      const r = invoiceRemaining(view, f);
      if (r > 0 && ["emise", "partielle"].includes(f.status)) events.push({ date: f.dueDate < T ? T : f.dueDate, amount: r, label: `${f.number} · ${view.get("clients", f.client)?.name ?? ""}`, href: `/factures/${f.id}` });
    }
    for (const f of view.list("factures-fournisseurs")) {
      const r = supplierInvoiceRemaining(view, f);
      if (r > 0) events.push({ date: f.dueDate < T ? T : f.dueDate, amount: -r, label: `${f.supplierRef || f.number} · ${view.get("fournisseurs", f.fournisseur)?.name ?? ""}`, href: `/factures-fournisseurs/${f.id}` });
    }
    events.sort((a, b) => a.date.localeCompare(b.date));
    const points: { label: string; value: number }[] = [];
    let bal = total;
    for (let d = 0; d <= horizon; d++) {
      const day = addDays(T, d);
      for (const e of events) if (e.date === day) bal += e.amount;
      points.push({ label: fdate(day).replace(/ \d{4}$/, ""), value: round2(bal) });
    }
    return { points, events: events.filter((e) => e.date <= addDays(T, horizon)) };
  }, [view, T, total, horizon]);

  const byCategory = useMemo(() => {
    const since = addDays(T, -90);
    const m = new Map<string, number>();
    for (const p of pays) if (p.direction === "sortie" && (p.date || "") >= since) m.set(p.category, (m.get(p.category) || 0) + (Number(p.amount) || 0));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: CASH_CATEGORIES.find((c) => c.value === k)?.label ?? k, value: round2(v) }));
  }, [pays, T]);

  const end = forecast.points[forecast.points.length - 1]?.value ?? total;
  const low = Math.min(...forecast.points.map((p) => p.value));
  const recent = [...pays].sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 8);

  return (
    <div style={lineStyle("finance")}>
      <PageHead
        line="finance"
        eyebrow="Finance"
        title="Trésorerie"
        subtitle="Où en est l'argent aujourd'hui, et où il en sera demain si chacun paie à l'échéance."
        actions={
          <>
            <Link href="/paiements/nouveau?direction=sortie" className="btn">
              <Icon name="minus" size={15} /> Décaissement
            </Link>
            <Link href="/paiements/nouveau?direction=entree" className="btn btn-line">
              <Icon name="plus" size={15} /> Encaissement
            </Link>
          </>
        }
      />
      <LineBar line="finance" here="tresorerie" />

      <div className="tickets">
        <div className="ticket" style={lineStyle("finance")}>
          <div className="ticket-label">Disponible aujourd&apos;hui</div>
          <div className="ticket-value">{money(total, { round: true })}</div>
          <div className="ticket-foot">{accounts.length} compte(s)</div>
        </div>
        <div className="ticket" style={lineStyle("achats")}>
          <div className="ticket-label">Prévu dans {horizon} jours</div>
          <div className="ticket-value">{money(end, { round: true })}</div>
          <div className="ticket-foot">
            <span className={end >= total ? "pos strong" : "neg strong"}>
              {end >= total ? "+" : ""}
              {money(end - total, { round: true })}
            </span>{" "}
            sur la période
          </div>
        </div>
        <div className="ticket" style={lineStyle(low < 0 ? "ventes" : "fabrication")}>
          <div className="ticket-label">Point bas prévu</div>
          <div className="ticket-value">{money(low, { round: true })}</div>
          <div className="ticket-foot">{low < 0 ? <Badge tone="danger">Découvert à anticiper</Badge> : "Pas de découvert en vue"}</div>
        </div>
      </div>

      <div className="grid-2 mt-16" style={{ gridTemplateColumns: "minmax(0,1.6fr) minmax(0,1fr)" }}>
        <ChartCard
          title="Prévisionnel de trésorerie"
          subtitle="Solde projeté avec les échéances clients et fournisseurs"
          actions={
            <select className="select" aria-label="Horizon de prévision" style={{ width: "auto", height: 30, borderRadius: 999 }} value={horizon} onChange={(e) => setHorizon(Number(e.target.value))}>
              <option value={30}>30 jours</option>
              <option value={60}>60 jours</option>
              <option value={90}>90 jours</option>
            </select>
          }
          chart={<LineChart points={forecast.points} format={(v) => money(v)} name="Solde de trésorerie projeté" color="var(--l-finance)" />}
          table={{ head: ["Jour", "Solde projeté"], rows: forecast.points.filter((_, i) => i % 5 === 0).map((p) => [p.label, money(p.value)]) }}
        />
        <Card title="Échéances à venir" icon="calendar">
          <div className="col gap-4" style={{ maxHeight: 300, overflowY: "auto" }}>
            {forecast.events.length === 0 && <p className="muted small">Aucune échéance sur la période.</p>}
            {forecast.events.slice(0, 40).map((e, i) => (
              <Link key={i} href={e.href} className="row between" style={{ padding: "6px 0", borderBottom: "1px solid var(--hair-2)", fontSize: 13 }}>
                <span className="muted small num" style={{ width: 64 }}>
                  {fdate(e.date).replace(/ \d{4}$/, "")}
                </span>
                <span className="grow ellipsis">{e.label}</span>
                <span className={`num strong ${e.amount < 0 ? "neg" : "pos"}`}>
                  {e.amount > 0 ? "+" : ""}
                  {money(e.amount, { round: true })}
                </span>
              </Link>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid-2 mt-16" style={{ gridTemplateColumns: "minmax(0,1.6fr) minmax(0,1fr)" }}>
        <ChartCard
          title="Encaissements et décaissements"
          subtitle="12 derniers mois"
          chart={<BarChart data={flows.map((f) => ({ label: monthShort(f.month), values: [f.inflow, f.outflow] }))} series={[{ name: "Encaissements", color: IN }, { name: "Décaissements", color: OUT }]} format={(v) => money(v, { round: true })} />}
          table={{ head: ["Mois", "Encaissements", "Décaissements", "Solde du mois"], rows: flows.map((f) => [monthLabel(f.month), money(f.inflow), money(f.outflow), money(f.inflow - f.outflow)]) }}
        />
        <Card title="Dépenses par catégorie" icon="hand-coins" actions={<span className="muted small">90 derniers jours</span>}>
          <HBars items={byCategory.slice(0, 8)} format={(v) => money(v, { round: true })} color="var(--l-finance)" />
        </Card>
      </div>

      <div className="grid-2 mt-16">
        <Card title="Comptes" icon="landmark" actions={<Link href="/comptes/nouveau" className="btn btn-ghost btn-sm"><Icon name="plus" size={13} /> Compte</Link>}>
          {accounts.map((a) => (
            <Link key={a.id} href={`/comptes/${a.id}`} className="row between" style={{ padding: "10px 0", borderBottom: "1px solid var(--hair-2)" }}>
              <span className="row">
                <Icon name={a.kind === "caisse" ? "coins" : a.kind === "epargne" ? "piggy-bank" : "landmark"} size={16} />
                <span>
                  <div className="strong">{a.name}</div>
                  <div className="muted small">{a.bank || (a.kind === "caisse" ? "Espèces" : "")}</div>
                </span>
              </span>
              <span className="num strong" style={{ fontSize: 16 }}>
                {money(accountBalance(view, a.id))}
              </span>
            </Link>
          ))}
        </Card>
        <Card title="Dernières opérations" icon="arrow-left-right" actions={<Link href="/paiements" className="small strong">Tout voir →</Link>}>
          {recent.map((p) => (
            <Link key={p.id} href={`/paiements/${p.id}`} className="row between" style={{ padding: "7px 0", borderBottom: "1px solid var(--hair-2)", fontSize: 13 }}>
              <span className="muted small num" style={{ width: 64 }}>
                {fdate(p.date).replace(/ \d{4}$/, "")}
              </span>
              <span className="grow ellipsis">{p.label}</span>
              <span className={`num strong ${p.direction === "sortie" ? "neg" : "pos"}`}>
                {p.direction === "sortie" ? "−" : "+"}
                {money(p.amount)}
              </span>
            </Link>
          ))}
        </Card>
      </div>
    </div>
  );
}
