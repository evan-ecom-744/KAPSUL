"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { LINE_MAP, stationForPath } from "@/lib/lines";
import { useView } from "@/lib/store";
import { useUI } from "@/lib/ui";
import { alerts } from "@/lib/insights";
import { getCollection, newRecordLabel } from "@/lib/schema";
import { canWrite } from "@/lib/security";
import type { CollectionDef } from "@/lib/types";
import { Pastille } from "./bits";
import Icon from "./Icon";

const HINTS = ["Rechercher ou demander…", "« nouvelle facture pour Café Lumière »", "« factures en retard »", "« stock bas »", "« combien ai-je encaissé ce mois ? »"];
const QUICK = ["factures", "devis", "commandes", "clients", "contacts", "achats", "articles", "notes-de-frais", "conges", "taches", "evenements", "sav"];

export default function Topbar() {
  const pathname = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const view = useView();
  const station = stationForPath(pathname, params);
  const openCmd = useUI((s) => s.openCmd);
  const setRail = useUI((s) => s.setRail);
  const studio = useUI((s) => s.studio);
  const setStudio = useUI((s) => s.setStudio);
  const [hint, setHint] = useState(0);
  const [bell, setBell] = useState(false);
  const bellRef = useRef<HTMLDivElement>(null);
  const list = useMemo(() => alerts(view), [view]);

  // Fil d'Ariane : module › page › fiche
  const segs = pathname.split("/").filter(Boolean);
  const def = segs[0] ? getCollection(segs[0]) : undefined;
  const rec = def && segs[1] && segs[1] !== "nouveau" ? view.get(def.key, segs[1]) : undefined;
  const leaf = segs[1] === "nouveau" && def ? newRecordLabel(def) : rec && def ? def.title(rec, view) : null;
  const line = station ? LINE_MAP[station.line] : undefined;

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

  const createMenu = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const items = QUICK.map((k) => getCollection(k))
      .filter((d): d is CollectionDef => !!d && !d.noCreate && canWrite(d.line))
      .map((d) => ({ label: newRecordLabel(d), icon: d.icon, run: () => router.push(`/${d.key}/nouveau`) }));
    items.push({ label: "Importer un fichier (IA)", icon: "sparkles", run: () => router.push("/depot") });
    useUI.getState().openMenu(r.right - 250, r.bottom + 6, items, "Créer");
  };

  return (
    <header className="topbar">
      <button className="top-btn menu-btn" onClick={() => setRail(true)} aria-label="Ouvrir le menu">
        <Icon name="menu" size={18} />
      </button>
      <nav className="crumbs" aria-label="Fil d'Ariane">
        {pathname === "/" ? (
          <span className="crumb here">
            <Icon name="home" size={15} /> Accueil
          </span>
        ) : (
          <>
            {line && line.key !== "bureau" && (
              <span className="crumb mod">
                <Pastille line={line.key} size="sm" />
                <span className="hide-sm">{line.name}</span>
              </span>
            )}
            {station && (
              <>
                {line && line.key !== "bureau" && <Icon name="chevron-right" size={13} className="faint" />}
                {leaf ? (
                  <Link className="crumb" href={station.href}>
                    {station.label}
                  </Link>
                ) : (
                  <span className="crumb here">{station.label}</span>
                )}
              </>
            )}
            {leaf && (
              <>
                <Icon name="chevron-right" size={13} className="faint" />
                <span className="crumb here ellipsis">{leaf}</span>
              </>
            )}
          </>
        )}
      </nav>
      <button className="top-search" onClick={() => openCmd()} aria-label="Rechercher ou demander (Ctrl K)">
        <Icon name="search" size={16} />
        <span className="ph" key={hint}>
          {HINTS[hint]}
        </span>
        <span className="kbd">Ctrl K</span>
      </button>
      <div className="top-actions">
        <button className="top-create" onClick={createMenu} title="Créer un document">
          <Icon name="plus" size={16} />
          <span className="hide-sm">Créer</span>
        </button>
        <button className={`top-btn ${studio ? "on" : ""}`} onClick={() => setStudio(!studio)} title={studio ? "Quitter le mode Studio" : "Mode Studio : déplacer les blocs et les champs"} data-station="studio">
          <Icon name="move" size={17} />
          <span className="lbl">{studio ? "Terminer" : "Studio"}</span>
        </button>
        <div style={{ position: "relative" }} ref={bellRef}>
          <button className="top-btn" onClick={() => setBell((b) => !b)} aria-label="Notifications">
            <Icon name="bell" size={17} />
            {list.length > 0 && <span className="dot">{list.length}</span>}
          </button>
          {bell && (
            <div className="popover">
              <div className="row between" style={{ padding: "6px 10px 8px" }}>
                <strong style={{ fontSize: 15 }}>Notifications</strong>
                <span className="muted small">{list.length ? `${list.length} à traiter` : "Tout est à jour"}</span>
              </div>
              {list.length === 0 && <p className="muted small" style={{ padding: 10 }}>Aucune alerte. Tout est en ordre.</p>}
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
              <Link href="/a-valider" className="btn btn-sm" style={{ margin: "8px 10px 4px", width: "calc(100% - 20px)" }} onClick={() => setBell(false)}>
                <Icon name="check-check" size={14} /> Tout voir dans « À valider »
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
