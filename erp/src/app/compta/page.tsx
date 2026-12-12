"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useDB, useView } from "@/lib/store";
import { buildEntries, buildFEC, JOURNALS, trialBalance, vatByMonth, type Entry } from "@/lib/accounting";
import { fdate, money, monthLabel, monthShort, num, todayISO } from "@/lib/format";
import { inPeriod, periodRange, PERIOD_OPTIONS } from "@/lib/periods";
import { Card, PageHead, lineStyle, Badge } from "@/components/bits";
import { BarChart, ChartCard } from "@/components/charts/Charts";
import LineBar from "@/components/LineBar";
import Icon from "@/components/Icon";
import { toast } from "@/lib/ui";

type Vue = "journal" | "balance" | "tva" | "fec";

function download(name: string, content: string, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export default function ComptaPage() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const view = useView();
  const settings = useDB((s) => s.settings);
  const vue = (params.get("vue") as Vue) || "journal";
  const [journal, setJournal] = useState<string>("");
  const [periode, setPeriode] = useState<string>("mois");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(80);
  const [year, setYear] = useState(todayISO().slice(0, 4));

  const entries = useMemo(() => buildEntries(view), [view]);
  const range = periodRange(periode);
  const filtered = useMemo(
    () =>
      entries
        .filter((e) => (!journal || e.journal === journal) && inPeriod(e.date, range) && (!q || `${e.piece} ${e.label}`.toLowerCase().includes(q.toLowerCase())))
        .reverse(),
    [entries, journal, range, q],
  );
  const balance = useMemo(() => trialBalance(entries, range?.[0], range?.[1]), [entries, range]);
  const vat = useMemo(() => vatByMonth(view).sort((a, b) => b.month.localeCompare(a.month)), [view]);
  const years = [...new Set(entries.map((e) => e.date.slice(0, 4)))].sort().reverse();
  const totalD = balance.reduce((s, r) => s + r.debit, 0);
  const totalC = balance.reduce((s, r) => s + r.credit, 0);

  const setVue = (v: Vue) => router.replace(`${pathname}${v === "journal" ? "" : `?vue=${v}`}`, { scroll: false });
  const here = vue === "tva" ? "tva" : "compta";

  const exportFEC = () => {
    const siren = (settings.company.siren || "000000000").replace(/\s/g, "");
    const content = buildFEC(entries, year);
    download(`${siren}FEC${year}1231.txt`, content, "text/plain;charset=utf-8");
    toast(`FEC ${year} exporté`, "success");
  };

  return (
    <div style={lineStyle("finance")}>
      <PageHead
        line="finance"
        eyebrow="Finance"
        title={vue === "tva" ? "TVA" : "Comptabilité"}
        subtitle={
          vue === "tva"
            ? "TVA collectée sur vos ventes, déductible sur vos achats, et solde à reverser — mois par mois."
            : "Chaque facture, ticket, achat et paiement passe automatiquement en écriture. Votre expert-comptable récupère le FEC en un clic."
        }
        actions={
          <button className="btn btn-line" onClick={() => setVue("fec")}>
            <Icon name="download" size={15} /> Export FEC
          </button>
        }
      />
      <LineBar line="finance" here={here} />

      <div className="tabs">
        {(
          [
            ["journal", "Journal"],
            ["balance", "Balance"],
            ["tva", "TVA"],
            ["fec", "Export FEC"],
          ] as [Vue, string][]
        ).map(([k, l]) => (
          <button key={k} className={`tab ${vue === k ? "on" : ""}`} onClick={() => setVue(k)}>
            {l}
          </button>
        ))}
      </div>

      {(vue === "journal" || vue === "balance") && (
        <div className="toolbar">
          {vue === "journal" && (
            <div className="search-mini">
              <Icon name="search" size={15} />
              <input className="input" placeholder="Pièce ou libellé…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          )}
          <select className="select" aria-label="Période" style={{ width: "auto", borderRadius: 999, background: "var(--card)" }} value={periode} onChange={(e) => setPeriode(e.target.value)}>
            <option value="">Toutes périodes</option>
            {PERIOD_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {vue === "journal" && (
            <div className="chips">
              <button className={`chip ${!journal ? "on" : ""}`} onClick={() => setJournal("")}>
                Tous
              </button>
              {Object.entries(JOURNALS).map(([k, l]) => (
                <button key={k} className={`chip ${journal === k ? "on" : ""}`} onClick={() => setJournal(k)}>
                  {k} · {l}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {vue === "journal" && (
        <div className="card">
          <div className="table-wrap">
            <table className="table compact static">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Écriture</th>
                  <th>Pièce</th>
                  <th>Compte</th>
                  <th>Libellé</th>
                  <th className="num">Débit</th>
                  <th className="num">Crédit</th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice(0, limit).map((e: Entry) =>
                  e.lines.map((l, i) => (
                    <tr key={`${e.num}-${i}`} style={i === 0 ? { borderTop: "2px solid var(--hair)" } : undefined}>
                      <td className="num">{i === 0 ? fdate(e.date) : ""}</td>
                      <td className="mono small">{i === 0 ? e.num : ""}</td>
                      <td>
                        {i === 0 && e.source ? (
                          <Link href={`/${e.source.collection}/${e.source.id}`} className="strong">
                            {e.piece}
                          </Link>
                        ) : i === 0 ? (
                          e.piece
                        ) : (
                          ""
                        )}
                      </td>
                      <td className="mono small">
                        {l.account}
                        {l.aux ? <span className="faint"> · {l.auxLabel || l.aux}</span> : ""}
                      </td>
                      <td className="ellipsis" style={{ maxWidth: 260 }}>
                        {l.label}
                      </td>
                      <td className="num">{l.debit ? money(l.debit) : ""}</td>
                      <td className="num">{l.credit ? money(l.credit) : ""}</td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
          <div className="row between" style={{ padding: 14 }}>
            <span className="muted small">
              {filtered.length} écriture(s) · toutes équilibrées
            </span>
            {filtered.length > limit && (
              <button className="btn btn-sm" onClick={() => setLimit((l) => l + 200)}>
                Afficher plus
              </button>
            )}
          </div>
        </div>
      )}

      {vue === "balance" && (
        <div className="card">
          <div className="table-wrap">
            <table className="table compact static">
              <thead>
                <tr>
                  <th>Compte</th>
                  <th>Intitulé</th>
                  <th className="num">Débit</th>
                  <th className="num">Crédit</th>
                  <th className="num">Solde</th>
                </tr>
              </thead>
              <tbody>
                {balance.map((r) => (
                  <tr key={r.account}>
                    <td className="mono">{r.account}</td>
                    <td>{r.label}</td>
                    <td className="num">{money(r.debit)}</td>
                    <td className="num">{money(r.credit)}</td>
                    <td className={`num strong ${r.solde < 0 ? "neg" : ""}`}>
                      {money(Math.abs(r.solde))} {r.solde > 0 ? "D" : r.solde < 0 ? "C" : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2}>Totaux</td>
                  <td className="num">{money(totalD)}</td>
                  <td className="num">{money(totalC)}</td>
                  <td className="num">{Math.abs(totalD - totalC) < 0.01 ? <Badge tone="success">Équilibrée</Badge> : <Badge tone="danger">Écart</Badge>}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {vue === "tva" && (
        <div className="col gap-16">
          <ChartCard
            title="TVA collectée et déductible"
            subtitle="12 derniers mois"
            chart={
              <BarChart
                data={[...vat].slice(0, 12).reverse().map((v) => ({ label: monthShort(v.month), values: [v.collected, v.deductible] }))}
                series={[
                  { name: "TVA collectée", color: "#FF4D1C" },
                  { name: "TVA déductible", color: "#2E5BFF" },
                ]}
                format={(v) => money(v)}
              />
            }
            table={{ head: ["Mois", "Collectée", "Déductible", "À reverser"], rows: vat.slice(0, 12).map((v) => [monthLabel(v.month), money(v.collected), money(v.deductible), money(v.net)]) }}
          />
          <div className="card">
            <div className="table-wrap">
              <table className="table compact static">
                <thead>
                  <tr>
                    <th>Mois</th>
                    <th>Bases par taux (ventes)</th>
                    <th className="num">Collectée</th>
                    <th className="num">Déductible</th>
                    <th className="num">Solde</th>
                  </tr>
                </thead>
                <tbody>
                  {vat.map((v) => (
                    <tr key={v.month}>
                      <td className="strong">{monthLabel(v.month)}</td>
                      <td className="small muted">
                        {v.bases
                          .filter((b) => b.base)
                          .map((b) => `${num(b.rate)} % : ${money(b.base, { round: true })}`)
                          .join(" · ")}
                      </td>
                      <td className="num">{money(v.collected)}</td>
                      <td className="num">{money(v.deductible)}</td>
                      <td className="num strong">{v.net >= 0 ? `${money(v.net)} à payer` : `${money(-v.net)} crédit`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <p className="muted small">
            Montants calculés selon le régime des débits (date de facture). Ils préparent votre déclaration CA3 : vérifiez-les avec votre expert-comptable avant télédéclaration.
          </p>
        </div>
      )}

      {vue === "fec" && (
        <div className="grid-2">
          <Card title="Fichier des Écritures Comptables" icon="file-text">
            <p className="muted">
              Format officiel exigé par l&apos;administration fiscale (article A47 A-1 du LPF) : 18 colonnes séparées par « | », dates AAAAMMJJ, montants à virgule. Votre
              expert-comptable l&apos;importe directement dans son logiciel.
            </p>
            <div className="row mt-16">
              <select className="select" aria-label="Exercice" style={{ width: 140 }} value={year} onChange={(e) => setYear(e.target.value)}>
                {(years.length ? years : [year]).map((y) => (
                  <option key={y} value={y}>
                    Exercice {y}
                  </option>
                ))}
              </select>
              <button className="btn btn-line" onClick={exportFEC}>
                <Icon name="download" size={15} /> Télécharger le FEC
              </button>
            </div>
            <p className="small faint mt-16">Nom du fichier : {(settings.company.siren || "SIREN").replace(/\s/g, "")}FEC{year}1231.txt</p>
          </Card>
          <Card title="Contrôles" icon="shield-check">
            <dl className="kv">
              <dt>Écritures générées</dt>
              <dd>{entries.filter((e) => e.date.startsWith(year)).length}</dd>
              <dt>Débit = crédit</dt>
              <dd>{entries.every((e) => Math.abs(e.lines.reduce((s, l) => s + l.debit - l.credit, 0)) < 0.01) ? "Oui ✓" : "Non"}</dd>
              <dt>SIREN renseigné</dt>
              <dd>{settings.company.siren ? "Oui ✓" : <Link href="/parametres">À compléter →</Link>}</dd>
              <dt>Journaux</dt>
              <dd>{Object.keys(JOURNALS).join(", ")}</dd>
            </dl>
          </Card>
        </div>
      )}
    </div>
  );
}
