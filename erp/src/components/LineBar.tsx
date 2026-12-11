"use client";
import Link from "next/link";
import type { LineKey } from "@/lib/types";
import { lineStations } from "@/lib/lines";
import { lineStyle } from "./bits";

/** Fil d'Ariane dessiné comme une ligne de métro : les stations de la ligne courante. */
export default function LineBar({ line, here }: { line: LineKey; here?: string }) {
  const stations = lineStations(line);
  return (
    <nav className="linebar" style={lineStyle(line)} aria-label="Stations de la ligne">
      {stations.map((s) => (
        <Link key={s.key} href={s.href} className={`linebar-stop ${s.key === here ? "here" : ""}`} aria-current={s.key === here ? "page" : undefined}>
          <span className="stop-dot" />
          <span className="stop-label">{s.label}</span>
        </Link>
      ))}
    </nav>
  );
}
