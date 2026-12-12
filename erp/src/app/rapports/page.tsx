"use client";
import { useMemo } from "react";
import type { DocLine } from "@/lib/types";
import { useView } from "@/lib/store";
import { monthlySeries } from "@/lib/insights";
import { lineTotal } from "@/lib/calc";
import { addDays, daysBetween, money, monthLabel, monthShort, pct, round2, todayISO } from "@/lib/format";
import { statusOptions, getCollection } from "@/lib/schema";
import { Card, PageHead, lineStyle, Delta } from "@/components/bits";
import { BarChart, ChartCard, HBars } from "@/components/charts/Charts";
import LineBar from "@/components/LineBar";

const REV = "#FF4D1C";
const EXP = "#2E5BFF";

export default function RapportsPage() {
  const view = useView();
  const T = todayISO();
  const series = useMemo(() => monthlySeries(view, 12), [view]);
  const since = addDays(T, -365);

  const stats = useMemo(() => {
    const factures = view.list("factures").filter((f) => !["brouillon", "annulee"].includes(f.status) && (f.date || "") >= since);
    const tickets = view.list("tickets-caisse").filter((t) => (t.date || "") >= since);
    const byClient = new Map<string, number>();
    const byArticle = new Map<string, { label: string; revenue: number; margin: number }>();
    const addLines = (lines: DocLine[]) => {
      for (const l of lines || []) {
        const key = l.articleId || l.label;
        const art = view.get("articles", l.articleId);
        const rev = lineTotal(l);
        const cost = (Number(art?.purchasePrice) || 0) * (Number(l.qty) || 0);
        const cur = byArticle.get(key) || { label: art?.name || l.label, revenue: 0, margin: 0 };
        cur.revenue += rev;
        cur.margin += rev - cost;
        byArticle.set(key, cur);
      }
    };
    for (const f of factures) {
      byClient.set(f.client, (byClient.get(f.client) || 0) + (Number(f.totalHT) || 0));
      addLines(f.lines);
    }
    for (const t of tickets) addLines(t.lines);
    const revenueInv = factures.reduce((s, f) => s + (Number(f.totalHT) || 0), 0);
    const revenuePos = tickets.reduce((s, t) => s + (Number(t.totalHT) || 0), 0);
    const revenue = revenueInv + revenuePos;
    const margin = [...byArticle.values()].reduce((s, a) => s + a.margin, 0);

    // Délai moyen de paiement (pondéré par les montants)
    let w = 0;
    let days = 0;
    for (const p of view.list("paiements")) {
      if (!p.facture || p.direction !== "entree") continue;
      const f = view.get("factures", p.facture);
      if (!f || (p.date || "") < since) continue;
      const a = Number(p.amount) || 0;
      w += a;
      days += a * Math.max(0, daysBetween(f.date, p.date));
    }
    const prevYear = view
      .list("factures")
      .filter((f) => !["brouillon", "annulee"].includes(f.status) && (f.date || "") >= addDays(since, -365) && (f.date || "") < since)
      .reduce((s, f) => s + (Number(f.totalHT) || 0), 0);

    return {
      revenue,
      revenueInv,
      revenuePos,
      margin,
      marginRate: revenue ? (margin / revenue) * 100 : 0,
      basket: factures.length ? revenueInv / factures.length : 0,
      basketPos: tickets.length ? revenuePos / tickets.length : 0,
      dso: w ? days / w : 0,
      prevYear,
      topClients: [...byClient.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id, v]) => ({ label: view.get("clients", id)?.name ?? "?", value: round2(v), href: `/clients/${id}` })),
      topArticles: [...byArticle.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 8),
    };
  }, [view, since]);

  const pipeline = useMemo(() => {
    const def = getCollection("opportunites")!;
    return statusOptions(def)
      .filter((o) => !["perdu"].includes(o.value))
      .map((o) => ({ label: o.label, value: round2(view.list("opportunites").filter((x) => x.stage === o.value).reduce((s, x) => s + (Number(x.amount) || 0), 0)) }));
  }, [view]);

  const hours = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of view.list("temps")) if ((t.date || "") >= addDays(T, -90)) m.set(t.projet, (m.get(t.projet) || 0) + (Number(t.hours) || 0));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id, v]) => ({ label: view.get("projets", id)?.name ?? "Sans projet", value: round2(v), href: id ? `/projets/${id}` : undefined }));
  }, [view, T]);

  const totalRev = series.reduce((s, x) => s + x.revenue, 0);
  const totalExp = series.reduce((s, x) => s + x.expenses, 0);

  return (
    <div style={lineStyle("bureau")}>
      <PageHead line="bureau" eyebrow="Pilotage · Analyse" title="Rapports" subtitle="Les chiffres qui comptent sur les 12 derniers mois, calculés en direct depuis vos documents." />
      <LineBar line="bureau" here="rapports" />

      <div className="tickets">
        <div className="ticket" style={lineStyle("ventes")}>
          <div className="ticket-label">Chiffre d&apos;affaires HT · 12 mois</div>
          <div className="ticket-value">{money(stats.revenue, { round: true })}</div>
          <div className="ticket-foot">
            <Delta value={stats.prevYear ? ((stats.revenueInv - stats.prevYear) / stats.prevYear) * 100 : null} /> factures vs 12 mois précédents
          </div>
        </div>
        <div className="ticket" style={lineStyle("fabrication")}>
          <div className="ticket-label">Marge brute estimée</div>
          <div className="ticket-value">{money(stats.margin, { round: true })}</div>
          <div className="ticket-foot">{pct(stats.marginRate)} du CA (coûts d&apos;achat des articles)</div>
        </div>
        <div className="ticket" style={lineStyle("projets")}>
          <div className="ticket-label">Panier moyen</div>
          <div className="ticket-value">{money(stats.basket, { round: true })}</div>
          <div className="ticket-foot">par facture · {money(stats.basketPos)} en caisse</div>
        </div>
        <div className="ticket" style={lineStyle("finance")}>
          <div className="ticket-label">Délai moyen de paiement</div>
          <div className="ticket-value">{Math.round(stats.dso)} jours</div>
          <div className="ticket-foot">entre facture et encaissement</div>
        </div>
      </div>

      <div className="mt-16">
        <ChartCard
          title="Chiffre d'affaires et dépenses"
          subtitle={`12 derniers mois · CA ${money(totalRev, { round: true })} HT · dépenses ${money(totalExp, { round: true })}`}
          chart={
            <BarChart
              data={series.map((s) => ({ label: monthShort(s.month), values: [s.revenue, s.expenses] }))}
              series={[
                { name: "Chiffre d'affaires HT", color: REV },
                { name: "Dépenses", color: EXP },
              ]}
              format={(v) => money(v, { round: true })}
              height={280}
            />
          }
          table={{ head: ["Mois", "CA HT", "Dépenses", "Écart"], rows: series.map((s) => [monthLabel(s.month), money(s.revenue), money(s.expenses), money(s.revenue - s.expenses)]) }}
        />
      </div>

      <div className="grid-2 mt-16">
        <ChartCard
          title="Meilleurs clients"
          subtitle="CA HT facturé, 12 mois"
          chart={<HBars items={stats.topClients} format={(v) => money(v, { round: true })} color={REV} />}
          table={{ head: ["Client", "CA HT"], rows: stats.topClients.map((c) => [c.label, money(c.value)]) }}
        />
        <ChartCard
          title="Meilleurs articles"
          subtitle="CA HT (factures + caisse), 12 mois"
          chart={<HBars items={stats.topArticles.map((a) => ({ label: a.label, value: round2(a.revenue) }))} format={(v) => money(v, { round: true })} color={REV} />}
          table={{ head: ["Article", "CA HT", "Marge"], rows: stats.topArticles.map((a) => [a.label, money(a.revenue), money(a.margin)]) }}
        />
      </div>

      <div className="grid-2 mt-16">
        <ChartCard
          title="Pipeline commercial"
          subtitle="Montant des opportunités par étape"
          chart={<HBars items={pipeline} format={(v) => money(v, { round: true })} color="var(--l-projets)" />}
          table={{ head: ["Étape", "Montant"], rows: pipeline.map((p) => [p.label, money(p.value)]) }}
        />
        <Card title="Répartition du CA" icon="bar-chart-3">
          <HBars
            items={[
              { label: "Factures (B2B)", value: round2(stats.revenueInv) },
              { label: "Caisse (comptoir)", value: round2(stats.revenuePos) },
            ]}
            format={(v) => money(v, { round: true })}
            color={REV}
          />
          {hours.length > 0 && (
            <>
              <div className="section-title mt-24">Heures passées par projet · 90 jours</div>
              <HBars items={hours} format={(v) => `${v} h`} color="var(--l-projets)" />
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
