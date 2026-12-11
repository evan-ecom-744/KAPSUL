"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { stationForPath } from "@/lib/lines";
import { useView } from "@/lib/store";
import { useUI } from "@/lib/ui";
import { alerts } from "@/lib/insights";
import { lineStyle, Pastille } from "./bits";
import Icon from "./Icon";

const HINTS = [
  "Où allez-vous ?  « nouvelle facture pour Café Lumière »",
  "Où allez-vous ?  « factures en retard »",
  "Où allez-vous ?  « stock bas »",
  "Où allez-vous ?  « devis de ce mois »",
  "Où allez-vous ?  « combien ai-je encaissé ce mois ? »",
];

export default function Topbar() {
  const pathname = usePathname();
  const params = useSearchParams();
  const view = useView();
  const station = stationForPath(pathname, params);
  const openCmd = useUI((s) => s.openCmd);
  const openAssistant = useUI((s) => s.openAssistant);
  const setRail = useUI((s) => s.setRail);
  const aiEnabled = useUI((s) => s.aiEnabled);
  const [hint, setHint] = useState(0);
  const [bell, setBell] = useState(false);
  const bellRef = useRef<HTMLDivElement>(null);
  const list = useMemo(() => alerts(view), [view]);

  useEffect(() => {
    const t = setInterval(() => setHint((h) => (h + 1) % HINTS.length), 4200);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!bell) return;
    const close = (e: MouseEvent) => bellRef.current && !bellRef.current.contains(e.target as Node) && setBell(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [bell]);

  return (
    <header className="topbar">
      <button className="top-btn menu-btn" onClick={() => setRail(true)} aria-label="Ouvrir le plan">
        <Icon name="menu" size={18} />
      </button>
      <button className="journey" onClick={() => openCmd()} aria-label="Rechercher ou demander (Ctrl K)">
        <span className="from" style={lineStyle(station?.line)}>
          {station ? <Pastille line={station.line} size="sm" /> : <Icon name="map-pin" size={14} />}
          {station ? station.label : "Plan général"}
        </span>
        <span className="dot-line" />
        <Icon name="search" size={16} />
        <span className="placeholder">{HINTS[hint]}</span>
        <span className="kbd">⌘ K</span>
      </button>
      <div className="top-actions">
        <div style={{ position: "relative" }} ref={bellRef}>
          <button className="top-btn" onClick={() => setBell((b) => !b)} aria-label="Alertes">
            <Icon name="bell" size={17} />
            {list.length > 0 && <span className="dot">{list.length}</span>}
          </button>
          {bell && (
            <div className="popover">
              <div className="row between" style={{ padding: "6px 10px 8px" }}>
                <strong className="title-md" style={{ fontSize: 16 }}>
                  Perturbations
                </strong>
                <span className="muted small">{list.length ? `${list.length} à traiter` : "Trafic fluide"}</span>
              </div>
              {list.length === 0 && <p className="muted small" style={{ padding: 10 }}>Aucune alerte. Tout circule normalement.</p>}
              {list.map((a) => (
                <Link key={a.id} href={a.href} className="alert-item" onClick={() => setBell(false)}>
                  <Pastille line={a.line} size="sm" />
                  <span className="grow">
                    <div className="strong" style={{ fontSize: 13 }}>
                      {a.title}
                    </div>
                    <div className="muted small ellipsis">{a.detail}</div>
                  </span>
                  <Icon name="chevron-right" size={14} className="faint" />
                </Link>
              ))}
            </div>
          )}
        </div>
        <button className="top-btn ai" onClick={() => openAssistant()} title={aiEnabled === false ? "IA non configurée : mode local" : "Ouvrir l'Aiguilleur (Ctrl J)"}>
          <span className="ai-orb" style={{ width: 20, height: 20 }} />
          <span className="lbl">Aiguilleur</span>
        </button>
      </div>
    </header>
  );
}
