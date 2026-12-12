"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { LineKey, Station } from "@/lib/types";
import { LINES, STATION_MAP, lineStations, stationForPath } from "@/lib/lines";
import { useDB, useView } from "@/lib/store";
import { useUI } from "@/lib/ui";
import { stationCounts } from "@/lib/inbox";
import { accessFor, ROLES, useCurrentUser } from "@/lib/security";
import { stationMenu, toggleFavorite } from "@/lib/menus";
import { initials } from "@/lib/format";
import { lineStyle } from "./bits";
import Icon from "./Icon";

const TOP = ["a-valider", "depot", "agenda"];
const ANALYSE = ["visuels", "rapports"];
const MODULES = LINES.filter((l) => l.key !== "bureau");

export default function Sidebar() {
  const pathname = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const view = useView();
  const company = useDB((s) => s.settings.company.name);
  const demo = useDB((s) => s.demo);
  const favorites = useDB((s) => s.prefs.favorites);
  const railOpen = useUI((s) => s.railOpen);
  const spotlight = useUI((s) => s.spotlight);
  const user = useCurrentUser();
  const current = stationForPath(pathname, params);
  const [manual, setManual] = useState<Partial<Record<LineKey, boolean>>>({});
  const counts = useMemo(() => stationCounts(view), [view]);
  const spotLine = spotlight ? STATION_MAP[spotlight]?.line : undefined;
  const isOpen = (k: LineKey) => spotLine === k || (manual[k] ?? current?.line === k);
  const allowed = (line: LineKey) => accessFor(user.role, line) !== "none";

  const ctx = (e: React.MouseEvent, key: string) => {
    e.preventDefault();
    e.stopPropagation();
    useUI.getState().openMenu(e.clientX, e.clientY, stationMenu(key, (p) => router.push(p)), STATION_MAP[key]?.label);
  };

  const item = (st: Station | undefined, opts: { sub?: boolean } = {}) => {
    if (!st) return null;
    if (st.line !== "bureau" && !allowed(st.line)) return null;
    const c = counts[st.key];
    const active = current?.key === st.key;
    return (
      <Link
        key={st.key}
        href={st.href}
        data-station={st.key}
        className={`side-item ${opts.sub ? "sub" : ""} ${active ? "on" : ""} ${spotlight === st.key ? "spot" : ""}`}
        style={lineStyle(st.line)}
        onContextMenu={(e) => ctx(e, st.key)}
        aria-current={active ? "page" : undefined}
      >
        {!opts.sub && (
          <span className="side-ic">
            <Icon name={st.icon || "circle-dot"} size={16} />
          </span>
        )}
        <span className="ellipsis grow">{st.label}</span>
        {c && <span className={`side-count ${c.hot ? "hot" : ""}`}>{c.n}</span>}
      </Link>
    );
  };

  return (
    <aside className={`side ${railOpen ? "open" : ""}`} aria-label="Menu principal">
      <Link href="/" className="side-brand">
        <span className="logo">N</span>
        <span className="grow" style={{ minWidth: 0 }}>
          <b>Nova</b>
          <small className="ellipsis">{company || "Mon entreprise"}</small>
        </span>
        {demo && <span className="demo-tag">Démo</span>}
      </Link>

      <nav className="side-scroll">
        <Link href="/" className={`side-item ${pathname === "/" ? "on" : ""}`} data-station="accueil">
          <span className="side-ic">
            <Icon name="home" size={16} />
          </span>
          <span className="grow">Accueil</span>
        </Link>
        {TOP.map((k) => item(STATION_MAP[k]))}

        <div className="side-label">Modules</div>
        {MODULES.filter((l) => allowed(l.key)).map((line) => {
          const open = isOpen(line.key);
          const stations = lineStations(line.key);
          const total = stations.reduce((s, st) => s + (counts[st.key]?.n || 0), 0);
          const hot = stations.some((st) => counts[st.key]?.hot);
          const here = current?.line === line.key;
          return (
            <div key={line.key} className={`side-group ${open ? "open" : ""} ${here ? "here" : ""}`} style={lineStyle(line.key)} data-module={line.key}>
              <button className="side-item side-head" onClick={() => setManual((m) => ({ ...m, [line.key]: !open }))} aria-expanded={open}>
                <span className="side-ic mod">
                  <Icon name={line.icon} size={15} />
                </span>
                <span className="grow ellipsis">{line.name}</span>
                {!open && total > 0 && <span className={`side-count ${hot ? "hot" : ""}`}>{total}</span>}
                <Icon name="chevron-right" size={14} className="chev" />
              </button>
              {open && <div className="side-sub">{stations.map((st) => item(st, { sub: true }))}</div>}
            </div>
          );
        })}

        <div className="side-label">Analyse</div>
        {ANALYSE.map((k) => item(STATION_MAP[k]))}

        {favorites.length > 0 && (
          <>
            <div className="side-label">Favoris</div>
            {favorites.map((f) => (
              <Link
                key={f.href}
                href={f.href}
                className={`side-item ${pathname === f.href ? "on" : ""}`}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  useUI.getState().openMenu(e.clientX, e.clientY, [
                    { label: "Ouvrir", icon: "arrow-right", run: () => router.push(f.href) },
                    { label: "Ouvrir dans un nouvel onglet", icon: "external", run: () => window.open(f.href, "_blank") },
                    { label: "Retirer des favoris", icon: "pin-off", run: () => toggleFavorite(f.href, f.label) },
                  ]);
                }}
              >
                <span className="side-ic fav">
                  <Icon name={f.icon || "star"} size={14} />
                </span>
                <span className="ellipsis grow">{f.label}</span>
              </Link>
            ))}
          </>
        )}
      </nav>

      <div className="side-foot">
        {item(STATION_MAP.conformite)}
        {item(STATION_MAP.parametres)}
        <button
          className="side-user"
          onClick={(e) => {
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
            useUI.getState().openMenu(r.left + 10, r.top - 8, userMenu(router.push), user.name);
          }}
        >
          <span className="avatar">{initials(user.name || "Vous")}</span>
          <span className="grow" style={{ minWidth: 0, textAlign: "left" }}>
            <b className="ellipsis">{user.name}</b>
            <small className="ellipsis">{ROLES.find((r) => r.value === user.role)?.label}</small>
          </span>
          <Icon name="more-v" size={15} />
        </button>
      </div>
    </aside>
  );
}

function userMenu(navigate: (p: string) => void) {
  const s = useDB.getState();
  const others = s.users.filter((u) => u.active && u.id !== s.security.currentUserId);
  const hasPin = s.users.some((u) => !!u.pinHash);
  return [
    { label: "Mon profil et sécurité", icon: "user-cog", run: () => navigate("/parametres?onglet=utilisateurs") },
    { label: "Apparence et couleurs", icon: "palette", run: () => navigate("/parametres?onglet=apparence") },
    ...(others.length
      ? [
          {
            label: "Changer d'utilisateur",
            icon: "users",
            children: others.map((u) => ({
              label: u.name,
              icon: "user",
              run: () => {
                if (u.pinHash) useDB.setState({ locked: true });
                else {
                  useDB.setState({ security: { ...s.security, currentUserId: u.id } });
                  s.audit_("login", `Changement d'utilisateur : ${u.name}`);
                }
              },
            })),
          },
        ]
      : []),
    { separator: true, label: "" },
    {
      label: hasPin ? "Verrouiller l'écran" : "Verrouiller (définissez d'abord un code PIN)",
      icon: "lock",
      disabled: !hasPin,
      run: () => {
        s.audit_("lock", "Écran verrouillé");
        useDB.setState({ locked: true });
      },
    },
  ];
}
