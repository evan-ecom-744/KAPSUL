"use client";
import Link from "next/link";
import type { LineKey } from "@/lib/types";
import { lineStations } from "@/lib/lines";
import { lineStyle } from "./bits";
import Icon from "./Icon";

/** Onglets du module courant : toutes les pages du module, accessibles en un clic. */
export default function LineBar({ line, here }: { line: LineKey; here?: string }) {
  const stations = lineStations(line);
  return (
    <nav className="mod-tabs" style={lineStyle(line)} aria-label="Pages du module">
      {stations.map((s) => (
        <Link key={s.key} href={s.href} className={`mod-tab ${s.key === here ? "on" : ""}`} aria-current={s.key === here ? "page" : undefined} data-station={s.key}>
          <Icon name={s.icon || "circle-dot"} size={14} />
          <span>{s.label}</span>
        </Link>
      ))}
    </nav>
  );
}
