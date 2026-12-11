"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { search, looksLikeQuestion, type SearchResult } from "@/lib/search";
import { useView } from "@/lib/store";
import { useUI } from "@/lib/ui";
import { LINE_MAP } from "@/lib/lines";
import { lineStyle, Pastille } from "./bits";
import Icon from "./Icon";

type Item =
  | { type: "result"; r: SearchResult }
  | { type: "ai"; q: string }
  | { type: "example"; q: string; icon: string };

const SHORTCUTS: SearchResult[] = [
  { id: "s1", kind: "create", label: "Nouvelle facture", hint: "Ventes", href: "/factures/nouveau", line: "ventes", icon: "receipt", score: 0 },
  { id: "s2", kind: "create", label: "Nouveau devis", hint: "Ventes", href: "/devis/nouveau", line: "ventes", icon: "file-text", score: 0 },
  { id: "s3", kind: "create", label: "Nouveau bon de commande fournisseur", hint: "Achats", href: "/achats/nouveau", line: "achats", icon: "clipboard-list", score: 0 },
  { id: "s4", kind: "station", label: "Ouvrir la caisse", hint: "Ventes", href: "/caisse", line: "ventes", icon: "calculator", score: 0 },
  { id: "s5", kind: "station", label: "Déposer un fichier pour l'IA", hint: "Bureau", href: "/depot", line: "bureau", icon: "sparkles", score: 0 },
];
const EXAMPLES = [
  { q: "nouvelle facture pour Café Lumière", icon: "receipt" },
  { q: "factures en retard", icon: "filter" },
  { q: "stock bas", icon: "package" },
  { q: "devis de ce mois", icon: "file-text" },
  { q: "combien ai-je encaissé ce mois ?", icon: "sparkles" },
];

export default function CommandPalette() {
  const router = useRouter();
  const view = useView();
  const seed = useUI((s) => s.cmdSeed);
  const close = useUI((s) => s.closeCmd);
  const openAssistant = useUI((s) => s.openAssistant);
  const aiEnabled = useUI((s) => s.aiEnabled);
  const [q, setQ] = useState(seed);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const results = useMemo(() => (q.trim() ? search(q, view) : []), [q, view]);
  const isQuestion = q.trim() ? looksLikeQuestion(q, results) : false;

  const groups = useMemo(() => {
    const g: { title: string; items: Item[] }[] = [];
    if (!q.trim()) {
      g.push({ title: "Raccourcis", items: SHORTCUTS.map((r) => ({ type: "result", r })) });
      g.push({ title: "Essayez de taper", items: EXAMPLES.map((e) => ({ type: "example", q: e.q, icon: e.icon })) });
      return g;
    }
    const ai: Item = { type: "ai", q: q.trim() };
    if (isQuestion) g.push({ title: "Aiguilleur IA", items: [ai] });
    const actions = results.filter((r) => r.kind === "create" || r.kind === "filter");
    const stations = results.filter((r) => r.kind === "station");
    const records = results.filter((r) => r.kind === "record");
    if (actions.length) g.push({ title: "Itinéraire direct", items: actions.map((r) => ({ type: "result", r })) });
    if (stations.length) g.push({ title: "Stations", items: stations.map((r) => ({ type: "result", r })) });
    if (records.length) g.push({ title: "Fiches", items: records.map((r) => ({ type: "result", r })) });
    if (!isQuestion) g.push({ title: "Aiguilleur IA", items: [ai] });
    return g;
  }, [q, results, isQuestion]);

  const flat = groups.flatMap((g) => g.items);
  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector(".cmd-item.active")?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const run = (it: Item | undefined) => {
    if (!it) return;
    if (it.type === "example") {
      setQ(it.q);
      return;
    }
    if (it.type === "ai") {
      openAssistant(it.q);
      return;
    }
    close();
    router.push(it.r.href);
  };

  let idx = -1;
  return (
    <>
      <div className="overlay" onClick={close} />
      <div className="cmd" role="dialog" aria-label="Où allez-vous ?">
        <div className="cmd-input-row">
          <Icon name="route" size={20} />
          <input
            className="cmd-input"
            autoFocus
            value={q}
            placeholder="Où allez-vous ? Une page, un client, une action, une question…"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => Math.min(a + 1, flat.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                run(flat[active]);
              }
            }}
          />
          <span className="kbd">Échap</span>
        </div>
        <div className="cmd-body" ref={listRef}>
          {groups.map((g) => (
            <div key={g.title}>
              <div className="cmd-group">{g.title}</div>
              {g.items.map((it) => {
                idx++;
                const i = idx;
                const on = i === active;
                if (it.type === "ai")
                  return (
                    <button key="ai" className={`cmd-item ${on ? "active" : ""}`} onMouseEnter={() => setActive(i)} onClick={() => run(it)}>
                      <span className="ic ai">
                        <Icon name="sparkles" size={16} />
                      </span>
                      <span className="grow">
                        <div className="lbl">Demander à l&apos;Aiguilleur : « {it.q} »</div>
                        <div className="hint">{aiEnabled === false ? "IA non configurée : réponse locale à partir de vos données" : "Réponse rédigée par l'IA à partir de vos données"}</div>
                      </span>
                      <Icon name="enter" size={15} className="go" />
                    </button>
                  );
                if (it.type === "example")
                  return (
                    <button key={it.q} className={`cmd-item ${on ? "active" : ""}`} onMouseEnter={() => setActive(i)} onClick={() => run(it)}>
                      <span className="ic">
                        <Icon name={it.icon} size={16} />
                      </span>
                      <span className="lbl" style={{ fontWeight: 500 }}>
                        « {it.q} »
                      </span>
                      <Icon name="arrow-right" size={15} className="go" />
                    </button>
                  );
                const r = it.r;
                return (
                  <button key={r.id} className={`cmd-item ${on ? "active" : ""}`} onMouseEnter={() => setActive(i)} onClick={() => run(it)} style={lineStyle(r.line)}>
                    <span className="ic" style={r.kind === "create" ? { background: LINE_MAP[r.line].color, color: LINE_MAP[r.line].ink, borderColor: "var(--ink)" } : undefined}>
                      <Icon name={r.icon} size={16} />
                    </span>
                    <span className="grow" style={{ minWidth: 0 }}>
                      <div className="lbl ellipsis">{r.label}</div>
                      {r.hint && <div className="hint ellipsis">{r.hint}</div>}
                    </span>
                    <Pastille line={r.line} size="sm" />
                    <Icon name={on ? "enter" : "chevron-right"} size={15} className="go" />
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="cmd-foot">
          <span>
            <span className="kbd">↑</span> <span className="kbd">↓</span> naviguer
          </span>
          <span>
            <span className="kbd">Entrée</span> y aller
          </span>
          <span style={{ marginLeft: "auto" }}>
            <span className="kbd">⌘ J</span> assistant IA
          </span>
        </div>
      </div>
    </>
  );
}
