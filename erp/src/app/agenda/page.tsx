"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import type { LineKey } from "@/lib/types";
import { useView } from "@/lib/store";
import { invoiceRemaining, supplierInvoiceRemaining } from "@/lib/calc";
import { addDays, MONTHS_LONG, pad, parseISO, toISO, todayISO } from "@/lib/format";
import { PageHead, lineStyle, Pastille } from "@/components/bits";
import LineBar from "@/components/LineBar";
import Icon from "@/components/Icon";
import { LINES } from "@/lib/lines";

interface Ev {
  date: string;
  time?: string;
  title: string;
  line: LineKey;
  href: string;
}

const DOW = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

export default function AgendaPage() {
  const view = useView();
  const T = todayISO();
  const [cursor, setCursor] = useState(() => T.slice(0, 7));
  const [hidden, setHidden] = useState<Set<LineKey>>(new Set());

  const [y, m] = cursor.split("-").map(Number);
  const first = new Date(y, m - 1, 1);
  const start = toISO(new Date(y, m - 1, 1 - ((first.getDay() + 6) % 7)));
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const end = days[days.length - 1];

  const events = useMemo(() => {
    const out: Ev[] = [];
    const inRange = (d?: string) => !!d && d >= start && d <= end;
    const nm = (c: string, id?: string) => {
      const r = id ? view.get(c, id) : undefined;
      return r ? (c === "employes" ? `${r.firstName} ${r.lastName}` : r.name || r.title || "") : "";
    };
    for (const e of view.list("evenements")) if (inRange(e.date)) out.push({ date: e.date, time: e.time, title: e.title, line: "projets", href: `/evenements/${e.id}` });
    for (const f of view.list("factures"))
      if (inRange(f.dueDate) && invoiceRemaining(view, f) > 0 && ["emise", "partielle"].includes(f.status)) out.push({ date: f.dueDate, title: `Échéance ${f.number} · ${nm("clients", f.client)}`, line: "ventes", href: `/factures/${f.id}` });
    for (const f of view.list("factures-fournisseurs"))
      if (inRange(f.dueDate) && supplierInvoiceRemaining(view, f) > 0) out.push({ date: f.dueDate, title: `À payer : ${nm("fournisseurs", f.fournisseur)}`, line: "achats", href: `/factures-fournisseurs/${f.id}` });
    for (const a of view.list("achats")) if (inRange(a.expectedDate) && ["envoye", "confirme"].includes(a.status)) out.push({ date: a.expectedDate, title: `Réception ${a.number}`, line: "achats", href: `/achats/${a.id}` });
    for (const l of view.list("livraisons")) if (inRange(l.date) && l.status !== "livree") out.push({ date: l.date, title: `Livraison ${l.number}`, line: "stock", href: `/livraisons/${l.id}` });
    for (const o of view.list("fabrications")) if (inRange(o.plannedDate) && o.status !== "annule") out.push({ date: o.plannedDate, title: `OF ${o.qty} × ${nm("articles", o.product)}`, line: "fabrication", href: `/fabrications/${o.id}` });
    for (const e of view.list("equipements")) if (inRange(e.nextMaintenance)) out.push({ date: e.nextMaintenance, title: `Maintenance ${e.name}`, line: "fabrication", href: `/equipements/${e.id}` });
    for (const t of view.list("taches")) if (inRange(t.due) && t.status !== "termine") out.push({ date: t.due, title: t.title, line: "projets", href: `/taches/${t.id}` });
    for (const c of view.list("conges")) {
      if (c.status === "refuse" || !c.start) continue;
      for (let d = c.start; d <= (c.end || c.start); d = addDays(d, 1)) {
        const wd = parseISO(d)!.getDay();
        if (inRange(d) && wd !== 0 && wd !== 6) out.push({ date: d, title: `${nm("employes", c.employe)} absent(e)`, line: "equipe", href: `/conges/${c.id}` });
      }
    }
    return out.sort((a, b) => (a.time || "99").localeCompare(b.time || "99"));
  }, [view, start, end]);

  const visible = events.filter((e) => !hidden.has(e.line));
  const byDay = new Map<string, Ev[]>();
  for (const e of visible) byDay.set(e.date, [...(byDay.get(e.date) || []), e]);

  const shift = (n: number) => {
    const d = new Date(y, m - 1 + n, 1);
    setCursor(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
  };
  const usedLines = LINES.filter((l) => events.some((e) => e.line === l.key));

  return (
    <div style={lineStyle("projets")}>
      <PageHead
        line="projets"
        eyebrow="Ligne P · Projets & SAV"
        title="Agenda"
        subtitle="Rendez-vous, échéances de paiement, livraisons, fabrications, maintenances et absences : tout le réseau sur un seul calendrier."
        actions={
          <Link href="/evenements/nouveau" className="btn btn-line">
            <Icon name="calendar-plus" size={15} /> Nouveau rendez-vous
          </Link>
        }
      />
      <LineBar line="projets" here="agenda" />
      <div className="toolbar">
        <button className="btn btn-icon" onClick={() => shift(-1)} aria-label="Mois précédent">
          <Icon name="chevron-left" size={16} />
        </button>
        <h2 className="title-md" style={{ minWidth: 190, textAlign: "center", textTransform: "capitalize" }}>
          {MONTHS_LONG[m - 1]} {y}
        </h2>
        <button className="btn btn-icon" onClick={() => shift(1)} aria-label="Mois suivant">
          <Icon name="chevron-right" size={16} />
        </button>
        <button className="btn btn-sm" onClick={() => setCursor(T.slice(0, 7))}>
          Aujourd&apos;hui
        </button>
        <div className="grow" />
        <div className="chips">
          {usedLines.map((l) => (
            <button
              key={l.key}
              className={`chip ${hidden.has(l.key) ? "" : "on"}`}
              style={hidden.has(l.key) ? undefined : { background: "var(--card)", color: "var(--ink)", borderColor: "var(--ink)" }}
              onClick={() =>
                setHidden((h) => {
                  const n = new Set(h);
                  if (n.has(l.key)) n.delete(l.key);
                  else n.add(l.key);
                  return n;
                })
              }
            >
              <Pastille line={l.key} size="sm" /> {l.name}
            </button>
          ))}
        </div>
      </div>
      <div className="card" style={{ overflow: "hidden" }}>
        <div className="cal">
          {DOW.map((d) => (
            <div key={d} className="cal-h">
              {d}
            </div>
          ))}
          {days.map((d) => {
            const evs = byDay.get(d) || [];
            const out = d.slice(0, 7) !== cursor;
            return (
              <div key={d} className={`cal-d ${out ? "out" : ""} ${d === T ? "today" : ""}`}>
                <Link href={`/evenements/nouveau?date=${d}`} className="cal-n" title="Ajouter un rendez-vous ce jour">
                  {Number(d.slice(8))}
                </Link>
                {evs.slice(0, 4).map((e, i) => (
                  <Link key={i} href={e.href} className="cal-ev" style={lineStyle(e.line)} title={`${e.time ? `${e.time} · ` : ""}${e.title}`}>
                    {e.time && <strong>{e.time} </strong>}
                    {e.title}
                  </Link>
                ))}
                {evs.length > 4 && <span className="tiny muted">+ {evs.length - 4} autre(s)</span>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
