"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { db, useList } from "@/lib/store";
import { stockMap, STOCKED_TYPES } from "@/lib/calc";
import { money, norm, num, parseNumber, round2, todayISO } from "@/lib/format";
import { toast } from "@/lib/ui";
import { Badge, PageHead, lineStyle, Empty } from "@/components/bits";
import LineBar from "@/components/LineBar";
import Icon from "@/components/Icon";

export default function InventairePage() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const alerte = params.get("alerte") === "1";
  const articles = useList("articles");
  const mouvements = useList("mouvements");
  const boms = useList("nomenclatures");
  const [q, setQ] = useState("");
  const [counting, setCounting] = useState(false);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const stock = useMemo(() => stockMap(mouvements), [mouvements]);

  const rows = useMemo(
    () =>
      articles
        .filter((a) => STOCKED_TYPES.includes(a.type) && a.active !== false)
        .map((a) => {
          const s = stock.get(a.id) ?? 0;
          const min = Number(a.minStock) || 0;
          const state = s <= 0 ? "rupture" : s <= min ? "bas" : "ok";
          return { a, s, min, state, value: round2(s * (Number(a.purchasePrice) || 0)) };
        })
        .filter((r) => (!alerte || r.state !== "ok") && (!q || norm(`${r.a.name} ${r.a.ref ?? ""} ${r.a.category ?? ""} ${r.a.location ?? ""}`).includes(norm(q))))
        .sort((x, y) => (x.state === y.state ? x.a.name.localeCompare(y.a.name, "fr") : x.state === "rupture" ? -1 : y.state === "rupture" ? 1 : x.state === "bas" ? -1 : 1)),
    [articles, stock, alerte, q],
  );
  const all = articles.filter((a) => STOCKED_TYPES.includes(a.type) && a.active !== false);
  const totalValue = all.reduce((s, a) => s + (stock.get(a.id) ?? 0) * (Number(a.purchasePrice) || 0), 0);
  const lowCount = all.filter((a) => (stock.get(a.id) ?? 0) <= (Number(a.minStock) || 0)).length;

  const setAlerte = (v: boolean) => router.replace(`${pathname}${v ? "?alerte=1" : ""}`, { scroll: false });

  const applyCount = () => {
    let n = 0;
    for (const [id, txt] of Object.entries(counts)) {
      if (txt.trim() === "") continue;
      const counted = parseNumber(txt);
      if (isNaN(counted)) continue;
      const diff = round2(counted - (stock.get(id) ?? 0));
      if (!diff) continue;
      db.create("mouvements", { date: todayISO(), article: id, qty: diff, kind: "inventaire", reference: `Inventaire du ${todayISO()}` });
      n++;
    }
    setCounts({});
    setCounting(false);
    toast(n ? `${n} écart(s) d'inventaire enregistré(s)` : "Aucun écart : le stock est juste", "success");
  };

  return (
    <div style={lineStyle("stock")}>
      <PageHead
        line="stock"
        eyebrow="Ligne S · Stock"
        title="Inventaire"
        subtitle="Le stock en temps réel, ce qui manque, et le comptage d'inventaire en quelques minutes."
        actions={
          counting ? (
            <>
              <button className="btn" onClick={() => (setCounting(false), setCounts({}))}>
                Annuler
              </button>
              <button className="btn btn-line" onClick={applyCount}>
                <Icon name="check" size={15} /> Valider le comptage
              </button>
            </>
          ) : (
            <button className="btn btn-line" onClick={() => setCounting(true)}>
              <Icon name="clipboard-check" size={15} /> Faire un inventaire
            </button>
          )
        }
      />
      <LineBar line="stock" here="inventaire" />

      <div className="tickets">
        <div className="ticket" style={lineStyle("stock")}>
          <div className="ticket-label">Valeur du stock (coût d&apos;achat)</div>
          <div className="ticket-value">{money(totalValue, { round: true })}</div>
          <div className="ticket-foot">{all.length} articles suivis</div>
        </div>
        <div className="ticket" style={lineStyle(lowCount ? "ventes" : "fabrication")}>
          <div className="ticket-label">Sous le seuil d&apos;alerte</div>
          <div className="ticket-value">{lowCount}</div>
          <div className="ticket-foot">
            <button className="btn btn-xs" onClick={() => setAlerte(!alerte)}>
              {alerte ? "Voir tout" : "Voir uniquement les alertes"}
            </button>
          </div>
        </div>
      </div>

      <div className="toolbar mt-16">
        <div className="search-mini">
          <Icon name="search" size={15} />
          <input className="input" placeholder="Article, référence, emplacement…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="chips">
          <button className={`chip ${!alerte ? "on" : ""}`} onClick={() => setAlerte(false)}>
            Tous
          </button>
          <button className={`chip ${alerte ? "on" : ""}`} onClick={() => setAlerte(true)}>
            Alertes <span className="n">{lowCount}</span>
          </button>
        </div>
        {counting && <span className="muted small">Saisissez les quantités comptées ; laissez vide ce que vous n&apos;avez pas compté.</span>}
      </div>

      <div className="card">
        {rows.length === 0 ? (
          <Empty line="stock" title={alerte ? "Aucune alerte" : "Aucun article stocké"} text={alerte ? "Tous les articles sont au-dessus de leur seuil." : "Créez des articles de type stocké, matière ou fabriqué."} />
        ) : (
          <div className="table-wrap">
            <table className="table compact">
              <thead>
                <tr>
                  <th>Article</th>
                  <th>Emplacement</th>
                  <th className="num">Stock</th>
                  <th className="num">Seuil</th>
                  <th className="num">Valeur</th>
                  <th>État</th>
                  <th>{counting ? "Compté" : ""}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ a, s, min, state, value }) => (
                  <tr key={a.id} onClick={() => !counting && router.push(`/articles/${a.id}`)}>
                    <td className="primary-cell">
                      {a.name}
                      <span className="cell-sub">{[a.ref, a.category].filter(Boolean).join(" · ")}</span>
                    </td>
                    <td>{a.location || <span className="faint">—</span>}</td>
                    <td className="num strong">
                      {num(s)} {a.unit}
                    </td>
                    <td className="num muted">{min ? num(min) : "—"}</td>
                    <td className="num">{money(value)}</td>
                    <td>{state === "rupture" ? <Badge tone="danger">Rupture</Badge> : state === "bas" ? <Badge tone="warning">Sous le seuil</Badge> : <Badge tone="success">OK</Badge>}</td>
                    <td onClick={(e) => e.stopPropagation()}>
                      {counting ? (
                        <input className="input num" style={{ width: 96, height: 32 }} inputMode="decimal" placeholder={num(s)} value={counts[a.id] ?? ""} onChange={(e) => setCounts((c) => ({ ...c, [a.id]: e.target.value }))} />
                      ) : state !== "ok" ? (
                        a.type === "fabrique" ? (
                          <Link className="btn btn-xs" href={`/fabrications/nouveau?product=${a.id}${boms.find((b) => b.product === a.id) ? `&nomenclature=${boms.find((b) => b.product === a.id)!.id}` : ""}`}>
                            <Icon name="flask-conical" size={12} /> Produire
                          </Link>
                        ) : (
                          <Link className="btn btn-xs" href={`/achats/nouveau?fournisseur=${a.fournisseur || ""}&article=${a.id}`}>
                            <Icon name="clipboard-list" size={12} /> Commander
                          </Link>
                        )
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
