"use client";
// Accueil : bannière Horizon + tableau de bord en blocs, personnalisable en mode Studio
// (glisser pour réordonner, changer la largeur, masquer, ajouter des blocs et des visuels épinglés).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import type { DashWidget, DBView, LineKey } from "@/lib/types";
import { useDB, useView } from "@/lib/store";
import { useActionCtx, useUI } from "@/lib/ui";
import { computeKpis, dailyBrief, departures, monthlySeries, type Kpis } from "@/lib/insights";
import { inboxItems } from "@/lib/inbox";
import { fdateLong, fdateShort, lastMonths, money, monthShort, timeAgo, todayISO, uid, ym } from "@/lib/format";
import { getCollection, newRecordLabel } from "@/lib/schema";
import { LINE_MAP } from "@/lib/lines";
import { DEFAULT_DASHBOARD, findVisual, setDashboard, WIDGETS } from "@/lib/reports";
import { canWrite, useCurrentUser, accessFor } from "@/lib/security";
import { Delta, lineStyle, Pastille } from "@/components/bits";
import { BarChart, HBars, LineChart, Sparkline } from "@/components/charts/Charts";
import VisualView from "@/components/visuels/VisualView";
import Icon from "@/components/Icon";

const SIZES: DashWidget["size"][] = [3, 4, 6, 8, 12];

export default function Home() {
  const view = useView();
  const router = useRouter();
  const settings = useDB((s) => s.settings);
  const demo = useDB((s) => s.demo);
  const prefsDash = useDB((s) => s.prefs.dashboard);
  const reports = useDB((s) => s.reports);
  const studio = useUI((s) => s.studio);
  const user = useCurrentUser();
  const k = useMemo(() => computeKpis(view), [view]);
  const brief = useMemo(() => dailyBrief(view, k), [view, k]);
  const inbox = useMemo(() => inboxItems(view), [view]);
  const [dragId, setDragId] = useState<string | null>(null);
  const widgets = prefsDash || DEFAULT_DASHBOARD;

  const hour = new Date().getHours();
  const hello = hour < 5 ? "Bonne nuit" : hour < 18 ? "Bonjour" : "Bonsoir";
  const first = (user.name || settings.user.name).split(" ")[0];
  const empty = view.list("factures").length === 0 && view.list("clients").length === 0;

  const move = (from: string, to: string) => {
    if (from === to) return;
    const arr = [...widgets];
    const i = arr.findIndex((w) => w.id === from);
    const [w] = arr.splice(i, 1);
    arr.splice(arr.findIndex((x) => x.id === to), 0, w);
    setDashboard(arr);
  };
  const resize = (id: string) => setDashboard(widgets.map((w) => (w.id === id ? { ...w, size: SIZES[(SIZES.indexOf(w.size) + 1) % SIZES.length] } : w)));
  const remove = (id: string) => setDashboard(widgets.filter((w) => w.id !== id));
  const addMenu = (e: React.MouseEvent) => {
    const pinned = reports.flatMap((r) => r.pages.flatMap((p) => p.visuals.map((v) => ({ r, v }))));
    useUI.getState().openMenu(
      e.clientX,
      e.clientY + 8,
      [
        ...WIDGETS.filter((w) => !widgets.some((x) => x.type === w.type)).map((w) => ({ label: w.label, icon: w.icon, hint: w.description, run: () => setDashboard([...widgets, { id: uid(), type: w.type, size: w.size }]) })),
        ...(pinned.length
          ? [{ label: "Un visuel de mes rapports", icon: "pie-chart", children: pinned.slice(0, 30).map(({ r, v }) => ({ label: `${v.title} (${r.name})`, run: () => setDashboard([...widgets, { id: uid(), type: "visual", size: 6, ref: { report: r.id, visual: v.id } }]) })) }]
          : [{ label: "Créer un visuel (onglet Visuels)", icon: "pie-chart", run: () => router.push("/visuels") }]),
        { separator: true, label: "" },
        { label: "Revenir à la disposition d'origine", icon: "rotate-cw", run: () => useDB.getState().setPrefs({ dashboard: null }) },
      ],
      "Ajouter un bloc",
    );
  };

  return (
    <div>
      <section className="hero">
        <div className="hero-sun" aria-hidden="true" />
        <div className="hero-txt">
          <div className="hero-date">
            {((d) => d.charAt(0).toUpperCase() + d.slice(1))(fdateLong(todayISO()))} · {settings.company.name || "Mon entreprise"}
            {demo && <span className="hero-tag">Données de démonstration</span>}
          </div>
          <h1>
            {hello} {first} 👋
          </h1>
          <div className="hero-brief">
            {brief.slice(0, 3).map((b) => (
              <p key={b}>{b}</p>
            ))}
          </div>
          <div className="hero-actions">
            <Link href="/a-valider" className="btn btn-white">
              <Icon name="check-check" size={15} /> {inbox.length ? `${inbox.length} élément${inbox.length > 1 ? "s" : ""} à valider` : "Tout est validé"}
            </Link>
            {canWrite("ventes") && (
              <Link href="/factures/nouveau" className="btn btn-glass">
                <Icon name="receipt" size={15} /> Nouvelle facture
              </Link>
            )}
            <Link href="/depot" className="btn btn-glass">
              <Icon name="sparkles" size={15} /> Déposer un document
            </Link>
            <button className="btn btn-glass" onClick={() => useUI.getState().openAssistant()}>
              <Icon name="message-circle" size={15} /> Demander à {useDB.getState().prefs.blob.name || "Bulle"}
            </button>
          </div>
        </div>
        <div className="hero-kpi">
          <span>Facturé ce mois (HT)</span>
          <b>{money(k.revenueMonth, { round: true })}</b>
          <small>
            <Delta value={k.revenuePrevMonth ? k.revenueTrend : null} /> vs mois dernier
          </small>
        </div>
      </section>

      {empty && (
        <div className="card row wrap welcome-card">
          <span className="drop-orb" />
          <div className="grow">
            <div className="title-md">Votre espace est prêt. Remplissons-le.</div>
            <p className="muted mt-8">Déposez vos fichiers existants (liste clients Excel, catalogue produits, factures PDF…) : l&apos;IA les lit et crée les fiches. Ou commencez à la main.</p>
          </div>
          <Link href="/depot" className="btn btn-primary">
            <Icon name="upload" size={15} /> Importer mes fichiers
          </Link>
          <Link href="/clients/nouveau" className="btn">
            <Icon name="user-plus" size={15} /> Premier client
          </Link>
        </div>
      )}

      {studio && (
        <div className="row wrap" style={{ margin: "4px 0 14px", gap: 8 }}>
          <button className="btn btn-primary" onClick={addMenu}>
            <Icon name="plus" size={15} /> Ajouter un bloc
          </button>
          <span className="muted small">Glissez un bloc par sa poignée pour le déplacer · « Largeur » change sa taille · l&apos;œil le masque.</span>
        </div>
      )}

      <div className="dash">
        {widgets.map((w) => {
          const meta = WIDGETS.find((x) => x.type === w.type);
          const spec = w.ref ? findVisual(w.ref.report, w.ref.visual) : undefined;
          if (w.type === "visual" && !spec) return null;
          if (!allowedWidget(w.type, user.role)) return null;
          const title = spec ? spec.title : meta?.label || w.type;
          return (
            <section
              key={w.id}
              className={`dash-w card s-${w.size} ${studio ? "studio" : ""} ${dragId === w.id ? "dragging" : ""}`}
              draggable={studio}
              onDragStart={() => setDragId(w.id)}
              onDragEnd={() => setDragId(null)}
              onDragOver={(e) => studio && e.preventDefault()}
              onDrop={() => dragId && move(dragId, w.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                useUI.getState().openMenu(e.clientX, e.clientY, [
                  { label: "Largeur suivante", icon: "expand", run: () => resize(w.id) },
                  { label: "Masquer ce bloc", icon: "eye-off", run: () => remove(w.id) },
                  { label: studio ? "Quitter le mode Studio" : "Personnaliser l'accueil (Studio)", icon: "move", run: () => useUI.getState().setStudio(!studio) },
                  ...(spec ? [{ label: "Ouvrir dans Visuels", icon: "pie-chart", run: () => router.push("/visuels") }] : []),
                ], title);
              }}
            >
              {w.type !== "kpis" && (
                <div className="card-head">
                  {studio && (
                    <span className="grip" title="Glisser pour déplacer">
                      <Icon name="grip-h" size={15} />
                    </span>
                  )}
                  <Icon name={spec ? "pie-chart" : meta?.icon || "square"} size={17} />
                  <h3 className="ellipsis">{title}</h3>
                  <WidgetLink type={w.type} />
                  {studio && <StudioTools w={w} onSize={() => resize(w.id)} onRemove={() => remove(w.id)} />}
                </div>
              )}
              {w.type === "kpis" && studio && (
                <div className="card-head">
                  <span className="grip">
                    <Icon name="grip-h" size={15} />
                  </span>
                  <h3>Chiffres clés</h3>
                  <StudioTools w={w} onSize={() => resize(w.id)} onRemove={() => remove(w.id)} />
                </div>
              )}
              <div className={`card-body ${w.type === "kpis" ? "flush" : ""}`}>
                <Widget type={w.type} view={view} k={k} inbox={inbox} spec={spec} />
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function allowedWidget(type: string, role: Parameters<typeof accessFor>[0]): boolean {
  const need: Record<string, LineKey> = { ca: "ventes", treso: "finance", topclients: "ventes", pipeline: "ventes", stock: "stock" };
  return !need[type] || accessFor(role, need[type]) !== "none";
}

function StudioTools({ w, onSize, onRemove }: { w: DashWidget; onSize: () => void; onRemove: () => void }) {
  return (
    <div className="row gap-4" style={{ marginLeft: "auto" }}>
      <button className="btn btn-xs" onClick={onSize} title="Changer la largeur">
        <Icon name="expand" size={12} /> {w.size}/12
      </button>
      <button className="btn btn-xs btn-icon" onClick={onRemove} title="Masquer">
        <Icon name="eye-off" size={12} />
      </button>
    </div>
  );
}

function WidgetLink({ type }: { type: string }) {
  const href: Record<string, string> = { avalider: "/a-valider", ca: "/rapports", treso: "/tresorerie", agenda: "/agenda", topclients: "/clients", pipeline: "/opportunites", stock: "/inventaire?alerte=1" };
  if (!href[type]) return null;
  return (
    <Link href={href[type]} className="small strong w-link">
      Tout voir →
    </Link>
  );
}

function Kpi({ line, label, value, foot, spark }: { line: LineKey; label: string; value: string; foot: React.ReactNode; spark?: number[] }) {
  return (
    <div className="kpi" style={lineStyle(line)}>
      <div className="kpi-l">
        <Pastille line={line} size="sm" />
        <span className="grow">{label}</span>
      </div>
      <div className="row" style={{ gap: 8, alignItems: "flex-end" }}>
        <div className="kpi-v">{value}</div>
        {spark && <Sparkline values={spark} label={label} width={70} color={LINE_MAP[line].color} />}
      </div>
      <div className="kpi-f">{foot}</div>
    </div>
  );
}

function Widget({ type, view, k, inbox, spec }: { type: string; view: DBView; k: Kpis; inbox: ReturnType<typeof inboxItems>; spec?: ReturnType<typeof findVisual> }) {
  const activity = useDB((s) => s.activity);
  const ctx = useActionCtx();
  const series = useMemo(() => monthlySeries(view, 12), [view]);
  if (type === "visual" && spec)
    return (
      <div style={{ height: 260 }}>
        <VisualView spec={spec} compact />
      </div>
    );
  switch (type) {
    case "kpis": {
      const cash = cashSeries(view);
      return (
        <div className="kpis">
          <Kpi line="ventes" label="Facturé ce mois (HT)" value={money(k.revenueMonth, { round: true })} spark={series.map((s) => s.revenue)} foot={<><Delta value={k.revenuePrevMonth ? k.revenueTrend : null} /> vs mois dernier</>} />
          <Kpi
            line="finance"
            label="À encaisser"
            value={money(k.receivable, { round: true })}
            foot={
              k.overdue > 0 ? (
                <Link href="/factures?statut=retard" className="neg strong">
                  dont {money(k.overdue, { round: true })} en retard →
                </Link>
              ) : (
                "Aucun retard de paiement"
              )
            }
          />
          <Kpi line="achats" label="Trésorerie" value={money(k.cash, { round: true })} spark={cash} foot={<>Dettes fournisseurs : {money(k.payable, { round: true })}</>} />
          <Kpi line="projets" label="Pipeline pondéré" value={money(k.pipelineWeighted, { round: true })} foot={<Link href="/opportunites" className="strong">{money(k.pipeline, { round: true })} en cours →</Link>} />
          <Kpi
            line="stock"
            label="Valeur du stock"
            value={money(k.stockValue, { round: true })}
            foot={
              k.lowStock.length ? (
                <Link href="/inventaire?alerte=1" className="strong" style={{ color: "var(--warn-ink)" }}>
                  {k.lowStock.length} article(s) sous le seuil →
                </Link>
              ) : (
                "Aucune rupture en vue"
              )
            }
          />
        </div>
      );
    }
    case "avalider":
      return inbox.length === 0 ? (
        <p className="muted small">Rien à valider : tout est à jour. 🎉</p>
      ) : (
        <div className="inbox-mini">
          {inbox.slice(0, 5).map((it) => (
            <div key={it.id} className="inbox-row" style={lineStyle(it.module)}>
              <span className="mod-ic">
                <Icon name={it.icon} size={15} />
              </span>
              <Link href={it.href} className="grow" style={{ minWidth: 0 }}>
                <div className="strong ellipsis" style={{ fontSize: 13 }}>
                  {it.title}
                </div>
                <div className="muted small ellipsis">{it.detail}</div>
              </Link>
              {it.run && canWrite(it.module) ? (
                <button className="btn btn-xs" onClick={() => void it.run!(ctx)}>
                  {it.actionLabel}
                </button>
              ) : (
                <Link className="btn btn-xs" href={it.href}>
                  {it.actionLabel}
                </Link>
              )}
            </div>
          ))}
          {inbox.length > 5 && (
            <Link href="/a-valider" className="small strong">
              + {inbox.length - 5} autres →
            </Link>
          )}
        </div>
      );
    case "ca":
      return <BarChart data={series.map((s) => ({ label: monthShort(s.month), values: [s.revenue, s.expenses] }))} series={[{ name: "Ventes HT", color: "var(--c1)" }, { name: "Dépenses", color: "var(--c2)" }]} format={(v) => money(v, { round: true })} height={230} />;
    case "treso": {
      const cash = cashSeries(view);
      return <LineChart points={lastMonths(12).map((m, i) => ({ label: monthShort(m), value: cash[i] }))} format={(v) => money(v, { round: true })} name="Trésorerie" color="var(--c3)" height={220} />;
    }
    case "agenda": {
      const deps = departures(view, 14).slice(0, 7);
      return deps.length === 0 ? (
        <p className="muted small">Rien de prévu dans les 14 prochains jours.</p>
      ) : (
        <div className="agenda-mini">
          {deps.map((d) => (
            <Link key={d.id} href={d.href} className={`ag-row ${d.state}`} style={lineStyle(d.line)}>
              <span className="ag-date">
                <b>{fdateShort(d.date).split(" ")[0]}</b>
                <small>{fdateShort(d.date).split(" ").slice(1).join(" ")}</small>
              </span>
              <span className="grow" style={{ minWidth: 0 }}>
                <div className="strong ellipsis" style={{ fontSize: 13 }}>
                  {d.title}
                </div>
                <div className="muted small ellipsis">{d.who}</div>
              </span>
              {d.state === "late" && <span className="badge tone-danger">En retard</span>}
            </Link>
          ))}
        </div>
      );
    }
    case "activite":
      return (
        <div className="col gap-4">
          {activity.length === 0 && <p className="muted small">Chaque création, validation ou import apparaîtra ici.</p>}
          {activity.slice(0, 7).map((a) => {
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
      );
    case "topclients": {
      const from = lastMonths(12)[0];
      const m = new Map<string, number>();
      for (const f of view.list("factures")) if (f.status !== "brouillon" && f.status !== "annulee" && ym(f.date || "") >= from) m.set(f.client, (m.get(f.client) || 0) + (Number(f.totalHT) || 0));
      const items = [...m.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([id, v]) => ({ label: view.get("clients", id)?.name || "?", value: v, href: `/clients/${id}` }));
      return items.length ? <HBars items={items} format={(v) => money(v, { round: true })} color="var(--c1)" /> : <p className="muted small">Pas encore de factures.</p>;
    }
    case "pipeline": {
      const def = getCollection("opportunites");
      const opts = def?.fields.find((f) => f.key === "stage")?.options || [];
      const items = opts
        .filter((o) => !["perdu"].includes(o.value))
        .map((o) => ({ label: o.label, value: view.list("opportunites").filter((x) => x.stage === o.value).reduce((s, x) => s + (Number(x.amount) || 0), 0), href: `/opportunites?f_stage=${o.value}` }))
        .filter((x) => x.value > 0);
      return items.length ? <HBars items={items} format={(v) => money(v, { round: true })} color="var(--c4)" /> : <p className="muted small">Aucune opportunité en cours.</p>;
    }
    case "stock":
      return k.lowStock.length === 0 ? (
        <p className="muted small">Aucun article sous le seuil d&apos;alerte.</p>
      ) : (
        <div className="col gap-4">
          {k.lowStock.slice(0, 6).map((a) => (
            <Link key={a.id} href={`/articles/${a.id}`} className="rel-row">
              <span className="grow ellipsis">{a.name}</span>
              <span className="badge tone-warning">seuil {a.minStock}</span>
            </Link>
          ))}
        </div>
      );
    case "raccourcis": {
      const keys = ["factures", "devis", "clients", "achats", "articles", "notes-de-frais", "taches", "evenements"];
      return (
        <div className="shortcuts">
          {keys
            .map((x) => getCollection(x))
            .filter((d): d is NonNullable<typeof d> => !!d && canWrite(d.line))
            .map((d) => (
              <Link key={d.key} href={`/${d.key}/nouveau`} className="shortcut" style={lineStyle(d.line)}>
                <span className="mod-ic">
                  <Icon name={d.icon} size={18} />
                </span>
                <span>{newRecordLabel(d)}</span>
              </Link>
            ))}
        </div>
      );
    }
    default:
      return <p className="muted small">Bloc inconnu.</p>;
  }
}

function cashSeries(view: DBView): number[] {
  const opening = view.list("comptes").reduce((s, a) => s + (Number(a.opening) || 0), 0);
  const pays = view.list("paiements");
  return lastMonths(12).map((m) => {
    const end = `${m}-31`;
    return opening + pays.filter((p) => (p.date || "") <= end).reduce((s, p) => s + (p.direction === "sortie" ? -1 : 1) * (Number(p.amount) || 0), 0);
  });
}
