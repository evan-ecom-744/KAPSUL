"use client";
import Link from "next/link";
import { useMemo } from "react";
import { useDB, useView } from "@/lib/store";
import { computeKpis, dailyBrief, monthlySeries } from "@/lib/insights";
import { fdateLong, lastMonths, money, timeAgo, todayISO } from "@/lib/format";
import { getCollection } from "@/lib/schema";
import { lineStyle, Delta, Pastille } from "@/components/bits";
import { Sparkline } from "@/components/charts/Charts";
import NetworkMap from "@/components/NetworkMap";
import DeparturesBoard from "@/components/DeparturesBoard";
import Icon from "@/components/Icon";
import type { LineKey } from "@/lib/types";

function Ticket({ line, label, value, foot, spark, sparkLabel }: { line: LineKey; label: string; value: string; foot: React.ReactNode; spark?: number[]; sparkLabel?: string }) {
  return (
    <div className="ticket" style={lineStyle(line)}>
      <div className="ticket-label">
        <Pastille line={line} size="sm" />
        <span className="grow">{label}</span>
      </div>
      <div className="row" style={{ alignItems: "center", gap: 8 }}>
        <div className="ticket-value">{value}</div>
        {spark && <Sparkline values={spark} label={sparkLabel || label} width={72} />}
      </div>
      <div className="ticket-foot">{foot}</div>
    </div>
  );
}

export default function Home() {
  const view = useView();
  const settings = useDB((s) => s.settings);
  const activity = useDB((s) => s.activity);
  const demo = useDB((s) => s.demo);
  const k = useMemo(() => computeKpis(view), [view]);
  const brief = useMemo(() => dailyBrief(view, k), [view, k]);
  const series = useMemo(() => monthlySeries(view, 12), [view]);

  const cashSeries = useMemo(() => {
    const opening = view.list("comptes").reduce((s, a) => s + (Number(a.opening) || 0), 0);
    const pays = view.list("paiements");
    return lastMonths(12).map((m) => {
      const end = `${m}-31`;
      return opening + pays.filter((p) => (p.date || "") <= end).reduce((s, p) => s + (p.direction === "sortie" ? -1 : 1) * (Number(p.amount) || 0), 0);
    });
  }, [view]);

  const hour = new Date().getHours();
  const hello = hour < 5 ? "Bonne nuit" : hour < 18 ? "Bonjour" : "Bonsoir";
  const first = settings.user.name.split(" ")[0];
  const empty = view.list("factures").length === 0 && view.list("clients").length === 0;

  return (
    <div>
      <div className="hello">
        <div>
          <div className="eyebrow">
            <span className="bar" style={{ background: "var(--ink)" }} />
            {fdateLong(todayISO())} · {settings.company.name || "Mon entreprise"}
            {demo && <span className="badge no-dot" style={{ background: "var(--l-stock)", color: "var(--ink)", marginLeft: 6 }}>Données de démonstration</span>}
          </div>
          <h1 className="title-xl">
            {hello} {first}.
          </h1>
          <div className="brief">
            {brief.map((b) => (
              <p key={b}>{b}</p>
            ))}
          </div>
        </div>
        <div className="col" style={{ gap: 8, minWidth: 230 }}>
          <Link href="/factures/nouveau" className="btn btn-line" style={lineStyle("ventes")}>
            <Icon name="receipt" size={15} /> Nouvelle facture
          </Link>
          <Link href="/devis/nouveau" className="btn">
            <Icon name="file-text" size={15} /> Nouveau devis
          </Link>
          <Link href="/depot" className="btn btn-primary">
            <Icon name="sparkles" size={15} /> Déposer un fichier pour l&apos;IA
          </Link>
        </div>
      </div>

      {empty && (
        <div className="card ink row wrap" style={{ padding: 20, marginBottom: 18, gap: 16 }}>
          <span className="ai-orb light" style={{ width: 40, height: 40 }} />
          <div className="grow">
            <div className="title-md">Votre réseau est prêt. Remplissons-le.</div>
            <p className="muted mt-8">
              Déposez vos fichiers existants (liste clients Excel, catalogue produits, factures PDF…) : l&apos;IA les lit et crée les fiches. Ou commencez à la main.
            </p>
          </div>
          <Link href="/depot" className="btn btn-primary">
            <Icon name="upload" size={15} /> Importer mes fichiers
          </Link>
          <Link href="/clients/nouveau" className="btn">
            <Icon name="user-plus" size={15} /> Premier client
          </Link>
        </div>
      )}

      <div className="tickets">
        <Ticket
          line="ventes"
          label="Facturé ce mois (HT)"
          value={money(k.revenueMonth, { round: true })}
          spark={series.map((s) => s.revenue)}
          sparkLabel="CA HT des 12 derniers mois"
          foot={
            <>
              <Delta value={k.revenuePrevMonth ? k.revenueTrend : null} /> vs mois dernier à date
            </>
          }
        />
        <Ticket
          line="finance"
          label="À encaisser"
          value={money(k.receivable, { round: true })}
          foot={
            k.overdue > 0 ? (
              <Link href="/factures?statut=retard" className="neg strong">
                dont {money(k.overdue, { round: true })} en retard ({k.overdueCount}) →
              </Link>
            ) : (
              "Aucun retard de paiement"
            )
          }
        />
        <Ticket
          line="achats"
          label="Trésorerie disponible"
          value={money(k.cash, { round: true })}
          spark={cashSeries}
          sparkLabel="Trésorerie en fin de mois, 12 derniers mois"
          foot={<>Dettes fournisseurs : {money(k.payable, { round: true })}</>}
        />
        <Ticket
          line="projets"
          label="Pipeline commercial pondéré"
          value={money(k.pipelineWeighted, { round: true })}
          foot={
            <Link href="/opportunites" className="strong">
              {money(k.pipeline, { round: true })} en négociation →
            </Link>
          }
        />
        <Ticket
          line="stock"
          label="Valeur du stock"
          value={money(k.stockValue, { round: true })}
          foot={
            k.lowStock.length ? (
              <Link href="/inventaire?alerte=1" className="strong" style={{ color: "var(--warn)" }}>
                {k.lowStock.length} article(s) sous le seuil →
              </Link>
            ) : (
              "Aucune rupture en vue"
            )
          }
        />
      </div>

      <section className="card" style={{ marginTop: 18 }}>
        <div className="card-head">
          <Icon name="map" size={17} />
          <h3>Plan du réseau</h3>
          <span className="muted small" style={{ marginLeft: "auto" }}>
            Tapez <span className="kbd">/</span> pour aller n&apos;importe où
          </span>
        </div>
        <div className="card-body" style={{ paddingTop: 6 }}>
          <NetworkMap />
        </div>
      </section>

      <div className="home-grid">
        <DeparturesBoard />
        <section className="card">
          <div className="card-head">
            <Icon name="clock" size={17} />
            <h3>Dernières activités</h3>
          </div>
          <div className="card-body" style={{ paddingTop: 8 }}>
            {activity.length === 0 && <p className="muted small">Rien encore : chaque création, validation ou import apparaîtra ici.</p>}
            {activity.slice(0, 9).map((a) => {
              const def = getCollection(a.collection);
              const inner = (
                <>
                  {def ? <Pastille line={def.line} size="sm" /> : <Icon name="circle-dot" size={14} />}
                  <span className="grow ellipsis">
                    <span className="muted">{a.verb === "create" ? "Créé · " : a.verb === "import" ? "Import · " : a.verb === "delete" ? "Supprimé · " : a.verb === "action" ? "" : "Modifié · "}</span>
                    {a.label}
                  </span>
                  <span className="faint small" style={{ whiteSpace: "nowrap" }}>
                    {timeAgo(a.at)}
                  </span>
                </>
              );
              return a.recordId && a.verb !== "delete" ? (
                <Link key={a.id} href={`/${a.collection}/${a.recordId}`} className="feed-item">
                  {inner}
                </Link>
              ) : (
                <div key={a.id} className="feed-item">
                  {inner}
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
