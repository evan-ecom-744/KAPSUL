"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { LineKey } from "@/lib/types";
import { LINES, lineStations, stationForPath } from "@/lib/lines";
import { useDB, useView } from "@/lib/store";
import { useUI } from "@/lib/ui";
import { invoiceRemaining, isOverdue } from "@/lib/calc";
import { initials } from "@/lib/format";
import { lineStyle, Pastille } from "./bits";
import Icon from "./Icon";

export default function Rail() {
  const pathname = usePathname();
  const params = useSearchParams();
  const view = useView();
  const settings = useDB((s) => s.settings);
  const demo = useDB((s) => s.demo);
  const railOpen = useUI((s) => s.railOpen);
  const current = stationForPath(pathname, params);
  const [manual, setManual] = useState<Partial<Record<LineKey, boolean>>>({});
  const isOpen = (k: LineKey) => manual[k] ?? current?.line === k;

  // Pastilles de compteurs « à traiter »
  const counts = useMemo(() => {
    const c: Record<string, { n: number; hot?: boolean }> = {};
    const overdue = view.list("factures").filter((f) => ["emise", "partielle"].includes(f.status) && isOverdue(f.dueDate) && invoiceRemaining(view, f) > 0).length;
    if (overdue) c.factures = { n: overdue, hot: true };
    const toValidate = view.list("factures-fournisseurs").filter((f) => f.status === "a_valider").length;
    if (toValidate) c["factures-fournisseurs"] = { n: toValidate };
    const leaves = view.list("conges").filter((x) => x.status === "demande").length;
    if (leaves) c.conges = { n: leaves };
    const ndf = view.list("notes-de-frais").filter((x) => x.status === "soumise").length;
    if (ndf) c["notes-de-frais"] = { n: ndf };
    const sav = view.list("sav").filter((x) => x.status === "nouveau").length;
    if (sav) c.sav = { n: sav, hot: true };
    const prep = view.list("livraisons").filter((x) => x.status === "a_preparer").length;
    if (prep) c.livraisons = { n: prep };
    const opps = view.list("opportunites").filter((x) => !["gagne", "perdu"].includes(x.stage)).length;
    if (opps) c.opportunites = { n: opps };
    return c;
  }, [view]);

  return (
    <aside className={`rail ${railOpen ? "open" : ""}`} aria-label="Plan du réseau">
      <Link href="/" className="rail-brand">
        <span className="brand-mark" />
        <span>
          <div className="brand-name">Réseau</div>
          <div className="brand-sub">ERP · plan de l&apos;entreprise</div>
        </span>
      </Link>
      <Link href="/" className={`rail-home ${pathname === "/" ? "active" : ""}`}>
        <Icon name="map" size={16} /> Plan général
        <span className="kbd" style={{ marginLeft: "auto", background: "transparent", color: "var(--night-ink-2)", borderColor: "#3a3a37" }}>
          ⌘K
        </span>
      </Link>
      <nav className="rail-scroll">
        {LINES.map((line) => {
          const open = isOpen(line.key);
          const total = line.stations.reduce((s, k) => s + (counts[k]?.n || 0), 0);
          return (
            <div key={line.key} className={`rail-line ${open ? "open" : ""}`} style={lineStyle(line.key)}>
              <button className="rail-line-head" onClick={() => setManual((m) => ({ ...m, [line.key]: !open }))} aria-expanded={open}>
                <Pastille line={line.key} size="sm" />
                <span>{line.name}</span>
                {!open && total > 0 ? <span className="count">{total}</span> : <Icon name="chevron-right" size={14} className="chev" />}
              </button>
              {open && (
                <div className="rail-stations">
                  {lineStations(line.key).map((st) => {
                    const c = counts[st.key];
                    return (
                      <Link key={st.key} href={st.href} className={`rail-station ${current?.key === st.key ? "active" : ""}`}>
                        <span className="ellipsis">{st.label}</span>
                        {c && <span className={`badge-count ${c.hot ? "hot" : ""}`}>{c.n}</span>}
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>
      <Link href="/parametres" className="rail-foot">
        <span className="avatar">{initials(settings.user.name || "Vous")}</span>
        <span className="grow" style={{ minWidth: 0 }}>
          <div className="ellipsis" style={{ color: "var(--night-ink)", fontWeight: 600, fontSize: 13 }}>
            {settings.user.name}
          </div>
          <div className="ellipsis">{settings.company.name || "Mon entreprise"}</div>
        </span>
        {demo && (
          <span className="badge no-dot" style={{ background: "var(--l-stock)", color: "var(--ink)" }}>
            Démo
          </span>
        )}
      </Link>
    </aside>
  );
}
