"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { LineKey } from "@/lib/types";
import { LINE_MAP, LINES, STATION_MAP } from "@/lib/lines";
import { useView } from "@/lib/store";
import { invoiceRemaining, isOverdue } from "@/lib/calc";
import { lowStockArticles } from "@/lib/insights";
import { lineStyle } from "./bits";

interface MapStation {
  key: string;
  x: number;
  y: number;
  /** Position de l'étiquette : décalage + ancrage. */
  lx: number;
  ly: number;
  anchor: "start" | "middle" | "end";
  inter?: boolean;
  label?: string;
}

const PATHS: { line: LineKey; d: string }[] = [
  { line: "ventes", d: "M80 200 H940" },
  { line: "ventes", d: "M420 200 V90" },
  { line: "achats", d: "M80 420 H940" },
  { line: "stock", d: "M560 90 V520 H430" },
  { line: "fabrication", d: "M140 310 H560" },
  { line: "finance", d: "M780 90 V520 L880 620" },
  { line: "equipe", d: "M300 620 H1110" },
  { line: "projets", d: "M1110 90 V620" },
];

const S = (key: string, x: number, y: number, pos: "above" | "below" | "right" | "left" | "above-left" | "below-left", o: Partial<MapStation> = {}): MapStation => {
  const p = {
    above: { lx: 0, ly: -20, anchor: "middle" as const },
    below: { lx: 0, ly: 30, anchor: "middle" as const },
    right: { lx: 18, ly: 5, anchor: "start" as const },
    left: { lx: -18, ly: 5, anchor: "end" as const },
    "above-left": { lx: -14, ly: -18, anchor: "end" as const },
    "below-left": { lx: -14, ly: 30, anchor: "end" as const },
  }[pos];
  return { key, x, y, ...p, ...o };
};

const STATIONS: MapStation[] = [
  S("clients", 80, 200, "above"),
  S("opportunites", 190, 200, "above"),
  S("devis", 300, 200, "above"),
  S("commandes", 420, 200, "below"),
  S("caisse", 420, 90, "above"),
  S("livraisons", 560, 200, "above-left", { inter: true }),
  S("factures", 780, 200, "above-left", { inter: true }),
  S("encaissements", 940, 200, "above"),
  S("fournisseurs", 80, 420, "below"),
  S("achats", 300, 420, "below", { label: "Bons de commande" }),
  S("receptions", 560, 420, "below-left", { inter: true }),
  S("factures-fournisseurs", 780, 420, "below-left", { inter: true, label: "Factures fourn." }),
  S("decaissements", 940, 420, "below"),
  S("articles", 560, 90, "right"),
  S("fabrications", 560, 310, "right", { inter: true }),
  S("mouvements", 560, 520, "right"),
  S("inventaire", 430, 520, "below"),
  S("equipements", 140, 310, "below"),
  S("nomenclatures", 330, 310, "below"),
  S("compta", 780, 90, "right"),
  S("tva", 780, 310, "right"),
  S("tresorerie", 780, 520, "left"),
  S("notes-de-frais", 880, 620, "below", { inter: true }),
  S("candidats", 300, 620, "below", { label: "Recrutement" }),
  S("employes", 470, 620, "below", { label: "Salariés" }),
  S("conges", 640, 620, "below"),
  S("temps", 1110, 620, "below", { inter: true }),
  S("agenda", 1110, 90, "right"),
  S("projets", 1110, 230, "right"),
  S("taches", 1110, 360, "right"),
  S("sav", 1110, 490, "right"),
];

export default function NetworkMap() {
  const router = useRouter();
  const view = useView();
  const [motion, setMotion] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  useEffect(() => {
    setMotion(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);

  const attention = useMemo(() => {
    const a: Record<string, number> = {};
    a.factures = view.list("factures").filter((f) => ["emise", "partielle"].includes(f.status) && isOverdue(f.dueDate) && invoiceRemaining(view, f) > 0).length;
    a.inventaire = lowStockArticles(view).length;
    a["factures-fournisseurs"] = view.list("factures-fournisseurs").filter((f) => f.status === "a_valider").length;
    a.conges = view.list("conges").filter((c) => c.status === "demande").length;
    a["notes-de-frais"] = view.list("notes-de-frais").filter((n) => n.status === "soumise").length;
    a.sav = view.list("sav").filter((t) => t.status === "nouveau").length;
    a.livraisons = view.list("livraisons").filter((l) => l.status === "a_preparer").length;
    return a;
  }, [view]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const s of STATIONS) {
      const st = STATION_MAP[s.key];
      if (st?.collection && !st.query) c[s.key] = view.list(st.collection).length;
    }
    return c;
  }, [view]);

  const hovered = hover ? STATION_MAP[hover] : null;

  return (
    <div className="map-card">
      <svg className="map-svg" viewBox="0 0 1240 690" role="group" aria-label="Plan du réseau de l'entreprise">
        <defs>
          <pattern id="mapgrid" width="30" height="30" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="1" fill="rgba(20,20,20,0.08)" />
          </pattern>
        </defs>
        <rect width="1240" height="690" fill="url(#mapgrid)" />
        {PATHS.map((p, i) => (
          <path key={i} d={p.d} stroke={LINE_MAP[p.line].color} strokeWidth={12} fill="none" strokeLinecap="round" strokeLinejoin="round" opacity={hover && STATION_MAP[hover]?.line !== p.line ? 0.35 : 1} />
        ))}
        {/* Rames en circulation */}
        {motion &&
          PATHS.filter((_, i) => i !== 1).map((p, i) => (
            <g key={`t${i}`}>
              <rect x={-13} y={-5} width={26} height={10} rx={5} fill="#141414" stroke="#fffdf8" strokeWidth={2}>
                <animateMotion dur={`${16 + i * 3}s`} repeatCount="indefinite" path={p.d} rotate="auto" keyPoints="0;1;0" keyTimes="0;0.5;1" calcMode="linear" />
              </rect>
            </g>
          ))}
        {STATIONS.map((s) => {
          const st = STATION_MAP[s.key];
          if (!st) return null;
          const label = s.label || st.label;
          const att = attention[s.key] || 0;
          return (
            <g
              key={s.key}
              className="st"
              role="link"
              tabIndex={0}
              aria-label={`${label}${att ? `, ${att} à traiter` : ""}`}
              onClick={() => router.push(st.href)}
              onKeyDown={(e) => e.key === "Enter" && router.push(st.href)}
              onMouseEnter={() => setHover(s.key)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(s.key)}
              onBlur={() => setHover(null)}
            >
              <circle cx={s.x} cy={s.y} r={22} fill="transparent" />
              <circle className="dot" cx={s.x} cy={s.y} r={s.inter ? 12 : 9} fill="#fffdf8" stroke="#141414" strokeWidth={s.inter ? 5 : 3.5} />
              <text
                className="lbl"
                x={s.x + s.lx}
                y={s.y + s.ly}
                textAnchor={s.anchor}
                fontSize={13.5}
                fontWeight={hover === s.key ? 800 : 650}
                fill="#141414"
                stroke="#f6f3ec"
                strokeWidth={5}
                paintOrder="stroke"
                strokeLinejoin="round"
              >
                {label}
              </text>
              {att > 0 && (
                <g>
                  <circle cx={s.x + 13} cy={s.y - 13} r={10} fill="#d22f27" stroke="#fffdf8" strokeWidth={2} />
                  <text x={s.x + 13} y={s.y - 9} textAnchor="middle" fontSize={11} fontWeight={800} fill="#fff">
                    {att > 99 ? "99+" : att}
                  </text>
                </g>
              )}
            </g>
          );
        })}
      </svg>
      <div className="map-legend">
        {LINES.map((l) => (
          <Link key={l.key} href={STATION_MAP[l.stations[0]]?.href || "/"} style={lineStyle(l.key)}>
            <span className="pastille sm">{l.code}</span>
            {l.name}
          </Link>
        ))}
        <span className="muted small" style={{ marginLeft: "auto" }}>
          {hovered ? (
            <>
              <strong style={{ color: "var(--ink)" }}>{hovered.label}</strong> — {hovered.description}
              {counts[hovered.key] !== undefined && ` · ${counts[hovered.key]} fiche(s)`}
            </>
          ) : (
            "Cliquez sur une station pour y aller · les pastilles rouges signalent ce qui attend"
          )}
        </span>
      </div>
    </div>
  );
}
