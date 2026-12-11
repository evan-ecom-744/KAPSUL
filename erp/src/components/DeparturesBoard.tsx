"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { departures } from "@/lib/insights";
import { useView } from "@/lib/store";
import { pad, parseISO, todayISO } from "@/lib/format";
import { Pastille } from "./bits";

const MON = ["JANV", "FÉVR", "MARS", "AVR", "MAI", "JUIN", "JUIL", "AOÛT", "SEPT", "OCT", "NOV", "DÉC"];
const boardDate = (iso: string) => {
  const d = parseISO(iso);
  return d ? `${pad(d.getDate())} ${MON[d.getMonth()]}` : iso;
};

/** Tableau des départs : toutes les échéances des 14 prochains jours, façon gare. */
export default function DeparturesBoard({ limit = 9 }: { limit?: number }) {
  const router = useRouter();
  const view = useView();
  const [now, setNow] = useState<Date | null>(null);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 20_000);
    return () => clearInterval(t);
  }, []);
  const deps = useMemo(() => departures(view, 14), [view]);
  const T = todayISO();
  const late = deps.filter((d) => d.state === "late");
  const upcoming = deps.filter((d) => d.state !== "late");
  // Les retards d'abord (les plus récents), puis les prochains départs
  const list = [...late.slice(-4).reverse(), ...upcoming];
  const shown = showAll ? list : list.slice(0, limit);

  return (
    <div className="board">
      <div className="board-head">
        <span className="board-title">Départs</span>
        <span className="small" style={{ color: "#8d8a82" }}>
          {deps.length} échéance(s) · {late.length} en retard
        </span>
        <span className="board-clock" suppressHydrationWarning>
          {now ? `${pad(now.getHours())}:${pad(now.getMinutes())}` : "--:--"}
        </span>
      </div>
      {shown.length === 0 ? (
        <div className="board-empty">AUCUN DÉPART PRÉVU · BON VOYAGE</div>
      ) : (
        <table className="board-table" style={{ tableLayout: "fixed" }}>
          <colgroup>
            <col style={{ width: 96 }} />
            <col style={{ width: 52 }} />
            <col />
            <col style={{ width: 112 }} />
          </colgroup>
          <thead>
            <tr>
              <th>Quand</th>
              <th>Ligne</th>
              <th>Destination</th>
              <th style={{ textAlign: "right" }}>État</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((d, i) => (
              <tr key={`${d.id}-${d.title}`} style={{ animationDelay: `${i * 45}ms` }} onClick={() => router.push(d.href)}>
                <td>
                  <span className="flap">{d.date === T ? d.time || "AUJ." : boardDate(d.date)}</span>
                </td>
                <td>
                  <Pastille line={d.line} size="sm" />
                </td>
                <td className="board-dest" style={{ whiteSpace: "normal" }}>
                  <div className="ellipsis">{d.title}</div>
                  {d.who && <div style={{ color: "#8d8a82", fontSize: 11.5, fontWeight: 400, fontFamily: "var(--f-mono)" }} className="ellipsis">{d.who}</div>}
                </td>
                <td style={{ textAlign: "right" }}>
                  <span className={`board-state ${d.state}`}>
                    {d.state === "late" ? `RETARD ${-d.delay} J` : d.state === "soon" ? (d.delay === 0 ? "À QUAI" : `DANS ${d.delay} J`) : "À L'HEURE"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {list.length > limit && (
        <button
          onClick={() => setShowAll((s) => !s)}
          style={{ width: "100%", background: "#161616", color: "#a9a59a", border: 0, borderTop: "1px solid #262626", padding: 10, fontFamily: "var(--f-mono)", fontSize: 11.5, letterSpacing: "0.1em" }}
        >
          {showAll ? "RÉDUIRE" : `VOIR LES ${list.length} DÉPARTS`}
        </button>
      )}
    </div>
  );
}
