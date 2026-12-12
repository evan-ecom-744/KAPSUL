"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import type { DocLine, Rec } from "@/lib/types";
import { db, useList, useSettings, useView } from "@/lib/store";
import { docTotals, newLine, stockMap, STOCKED_TYPES, withTotals } from "@/lib/calc";
import { money, norm, pad, round2, todayISO } from "@/lib/format";
import { confirmDialog, toast } from "@/lib/ui";
import { closeDay, unclosedDays } from "@/lib/caisse";
import { PageHead, lineStyle, Empty } from "@/components/bits";
import { RelationInput } from "@/components/fields/FieldInput";
import LineBar from "@/components/LineBar";
import Icon from "@/components/Icon";

const METHODS = [
  { value: "carte", label: "Carte", icon: "credit-card" },
  { value: "especes", label: "Espèces", icon: "coins" },
  { value: "cheque", label: "Chèque", icon: "file-text" },
];

const ttc = (a: Rec) => round2((Number(a.salePrice) || 0) * (1 + (Number(a.vat) || 0) / 100));

export default function CaissePage() {
  const view = useView();
  const settings = useSettings();
  const articles = useList("articles");
  const mouvements = useList("mouvements");
  const tickets = useList("tickets-caisse");
  const [cat, setCat] = useState<string>("");
  const [q, setQ] = useState("");
  const [cart, setCart] = useState<DocLine[]>([]);
  const [method, setMethod] = useState("carte");
  const [client, setClient] = useState<string | undefined>();
  const [given, setGiven] = useState("");
  const [last, setLast] = useState<Rec | null>(null);

  const sellable = useMemo(() => {
    const pos = articles.filter((a) => a.active !== false && a.pos);
    return pos.length ? pos : articles.filter((a) => a.active !== false && ["stocke", "fabrique"].includes(a.type) && Number(a.salePrice) > 0);
  }, [articles]);
  const catName = (id: unknown) => (id ? String(view.get("categories", String(id))?.name ?? id) : "");
  const cats = useMemo(() => [...new Set(sellable.map((a) => a.category).filter(Boolean))] as string[], [sellable]);
  const stock = useMemo(() => stockMap(mouvements), [mouvements]);
  const shown = sellable.filter((a) => (!cat || a.category === cat) && (!q || norm(`${a.name} ${a.ref ?? ""} ${a.barcode ?? ""}`).includes(norm(q))));

  const add = (a: Rec) => {
    setLast(null);
    setCart((c) => {
      const ex = c.find((l) => l.articleId === a.id);
      if (ex) return c.map((l) => (l === ex ? { ...l, qty: l.qty + 1 } : l));
      return [...c, newLine({ articleId: a.id, label: a.name, qty: 1, unit: a.unit || "u", price: Number(a.salePrice) || 0, vat: Number(a.vat) || 0 })];
    });
  };
  const setQty = (id: string, d: number) => setCart((c) => c.map((l) => (l.id === id ? { ...l, qty: Math.max(0, l.qty + d) } : l)).filter((l) => l.qty > 0));
  const totals = docTotals(cart);
  const change = method === "especes" && given ? round2(Number(given.replace(",", ".")) - totals.ttc) : null;

  const today = todayISO();
  const todays = tickets.filter((t) => t.date === today);
  const todaysTotal = todays.reduce((s, t) => s + (Number(t.totalTTC) || 0), 0);
  const pending = unclosedDays(tickets);
  const late = pending.filter((d) => d < today);

  const closeZ = async (date: string) => {
    const n = tickets.filter((t) => t.date === date && !t.closure).length;
    const ok = await confirmDialog(
      `Clôturer le ${date.split("-").reverse().join("/")} ? ${n} ticket(s) seront figés dans un ticket Z (totaux, TVA, modes de paiement, grand total perpétuel et empreinte chaînée). Cette opération est définitive.`,
    );
    if (!ok) return;
    const z = closeDay(date);
    if (z) toast(`${z.number} enregistré : ${money(z.totalTTC)} TTC`, "success");
  };

  const checkout = () => {
    if (!cart.length) return;
    const now = new Date();
    const accounts = view.list("comptes");
    const account = (method === "especes" ? accounts.find((a) => a.kind === "caisse") : accounts.find((a) => a.kind === "banque")) || accounts[0];
    const tk = db.create("tickets-caisse", withTotals({ date: today, time: `${pad(now.getHours())}:${pad(now.getMinutes())}`, paymentMethod: method, client, lines: cart }));
    for (const l of cart) {
      const a = view.get("articles", l.articleId);
      if (a && STOCKED_TYPES.includes(a.type)) db.create("mouvements", { date: today, article: a.id, qty: -l.qty, kind: "vente", reference: tk.number, origin: { collection: "tickets-caisse", id: tk.id, number: tk.number } });
    }
    db.create("paiements", {
      date: today,
      direction: "entree",
      amount: tk.totalTTC,
      method,
      account: account?.id,
      category: "vente",
      client,
      label: `Caisse — ${tk.number}`,
      reference: tk.number,
    });
    toast(`${tk.number} encaissé : ${money(tk.totalTTC)}`, "success");
    setLast(tk);
    setCart([]);
    setGiven("");
    setClient(undefined);
  };

  return (
    <div style={lineStyle("ventes")}>
      <PageHead
        line="ventes"
        eyebrow="Ventes"
        title="Caisse"
        subtitle={`Encaissement comptoir : stock et trésorerie sont mis à jour à chaque ticket. Aujourd'hui : ${todays.length} ticket(s), ${money(todaysTotal)} TTC.`}
        actions={
          <>
            <Link href="/clotures" className="btn">
              <Icon name="lock" size={15} /> Clôtures Z
            </Link>
            <Link href="/tickets-caisse" className="btn">
              <Icon name="scroll" size={15} /> Tickets
            </Link>
            <button className="btn btn-primary" disabled={!todays.some((t) => !t.closure)} onClick={() => closeZ(today)}>
              <Icon name="lock" size={15} /> Clôturer la journée
            </button>
          </>
        }
      />
      <LineBar line="ventes" here="caisse" />
      {late.length > 0 && (
        <div className="notice warn" style={{ marginBottom: 16 }}>
          <Icon name="alarm" size={16} />
          <span className="grow">
            {late.length === 1 ? "1 journée n'est pas clôturée" : `${late.length} journées ne sont pas clôturées`} ({late.slice(0, 4).map((d) => d.split("-").reverse().slice(0, 2).join("/")).join(", ")}
            {late.length > 4 ? "…" : ""}). La clôture journalière fige les ventes de caisse.
          </span>
          <button className="btn btn-sm" onClick={() => closeZ(late[0])}>
            Clôturer le {late[0].split("-").reverse().slice(0, 2).join("/")}
          </button>
        </div>
      )}
      <div className="pos-layout">
        <div>
          <div className="toolbar">
            <div className="search-mini" style={{ flex: "0 1 280px" }}>
              <Icon name="scan-barcode" size={15} />
              <input className="input" placeholder="Rechercher ou scanner…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
            </div>
            <div className="chips">
              <button className={`chip ${!cat ? "on" : ""}`} onClick={() => setCat("")}>
                Tout
              </button>
              {cats.map((c) => (
                <button key={c} className={`chip ${cat === c ? "on" : ""}`} onClick={() => setCat(c)}>
                  {catName(c)}
                </button>
              ))}
            </div>
          </div>
          {shown.length === 0 ? (
            <div className="card">
              <Empty line="ventes" title="Aucun article en caisse" text="Cochez « Vendu en caisse » sur vos fiches articles pour les voir apparaître ici." action={<Link className="btn" href="/articles">Ouvrir les articles</Link>} />
            </div>
          ) : (
            <div className="pos-grid">
              {shown.map((a) => {
                const s = stock.get(a.id) ?? 0;
                const inCart = cart.find((l) => l.articleId === a.id)?.qty;
                return (
                  <button key={a.id} className="pos-item" onClick={() => add(a)}>
                    {inCart ? (
                      <span className="badge no-dot" style={{ position: "absolute", top: 10, right: 10, background: "var(--ac)", color: "#fff" }}>
                        ×{inCart}
                      </span>
                    ) : null}
                    <span className="strong" style={{ fontSize: 13.5, lineHeight: 1.25, paddingRight: 26 }}>
                      {a.name}
                    </span>
                    <span className="muted small">{catName(a.category)}</span>
                    <span className="price">{money(ttc(a))}</span>
                    {STOCKED_TYPES.includes(a.type) && (
                      <span className={`small ${s <= (Number(a.minStock) || 0) ? "neg" : "muted"}`}>
                        Stock : {s} {a.unit}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <aside className="pos-cart card ink">
          <div className="card-head">
            <Icon name="shopping-cart" size={17} />
            <h3>Ticket en cours</h3>
            {cart.length > 0 && (
              <button className="btn btn-ghost btn-sm" style={{ marginLeft: "auto" }} onClick={() => setCart([])}>
                Vider
              </button>
            )}
          </div>
          <div className="card-body">
            {last && !cart.length && (
              <div className="col" style={{ alignItems: "center", textAlign: "center", padding: "10px 0 16px", gap: 8 }}>
                <span className="pastille lg" style={lineStyle("fabrication")}>
                  <Icon name="check" size={22} />
                </span>
                <div className="title-md">{last.number} encaissé</div>
                <div className="muted">{money(last.totalTTC)} · {METHODS.find((m) => m.value === last.paymentMethod)?.label}</div>
                <Link href={`/imprimer/tickets-caisse/${last.id}`} target="_blank" className="btn btn-sm">
                  <Icon name="printer" size={14} /> Imprimer le ticket
                </Link>
              </div>
            )}
            {!cart.length && !last && <p className="muted center" style={{ padding: "26px 0" }}>Touchez un article pour l&apos;ajouter.</p>}
            {cart.map((l) => (
              <div key={l.id} className="row" style={{ padding: "8px 0", borderBottom: "1px solid var(--hair-2)" }}>
                <span className="grow" style={{ minWidth: 0 }}>
                  <div className="ellipsis strong" style={{ fontSize: 13 }}>
                    {l.label}
                  </div>
                  <div className="muted small">{money(l.price * (1 + l.vat / 100))} TTC</div>
                </span>
                <span className="qty">
                  <button onClick={() => setQty(l.id, -1)} aria-label="Retirer un">
                    −
                  </button>
                  <span>{l.qty}</span>
                  <button onClick={() => setQty(l.id, 1)} aria-label="Ajouter un">
                    +
                  </button>
                </span>
                <span className="num strong" style={{ width: 76, textAlign: "right" }}>
                  {money(l.qty * l.price * (1 + l.vat / 100))}
                </span>
              </div>
            ))}
            {cart.length > 0 && (
              <>
                <div className="totals" style={{ width: "100%" }}>
                  <span className="muted">Dont TVA</span>
                  <span className="num">{money(totals.tva)}</span>
                  <span className="grand">À payer</span>
                  <span className="grand num">{money(totals.ttc)}</span>
                </div>
                <div className="segmented" style={{ width: "100%", marginTop: 14 }}>
                  {METHODS.map((m) => (
                    <button key={m.value} className={method === m.value ? "on" : ""} style={{ flex: 1, justifyContent: "center" }} onClick={() => setMethod(m.value)}>
                      <Icon name={m.icon} size={14} /> {m.label}
                    </button>
                  ))}
                </div>
                {method === "especes" && (
                  <div className="row mt-8">
                    <input className="input num" placeholder="Montant reçu" inputMode="decimal" value={given} onChange={(e) => setGiven(e.target.value)} />
                    {change !== null && !isNaN(change) && <span className={`strong ${change < 0 ? "neg" : ""}`} style={{ whiteSpace: "nowrap" }}>Rendu {money(Math.max(change, 0))}</span>}
                  </div>
                )}
                <div className="mt-8">
                  <RelationInput relation="clients" value={client} onChange={setClient} placeholder="Client (optionnel)" />
                </div>
                <button className="btn btn-primary btn-lg" style={{ width: "100%", marginTop: 14 }} onClick={checkout}>
                  <Icon name="check" size={17} /> Encaisser {money(totals.ttc)}
                </button>
              </>
            )}
            <p className="tiny faint mt-16">
              {settings.company.name || "Votre entreprise"} · tickets numérotés en continu, scellés et clôturés chaque jour (ticket Z).
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
