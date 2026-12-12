"use client";
// « Bulle » : la petite assistante molle de Nova. Une boule gélatineuse (physique à ressorts),
// qu'on peut attraper et déplacer, qui suit la souris des yeux et répond aux questions.
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useDB, useView } from "@/lib/store";
import { useUI, type AiAction, type ChatMessage } from "@/lib/ui";
import { askAssistant, setPrefill } from "@/lib/ai-client";
import { aiSnapshot } from "@/lib/insights";
import { aiDirectory } from "@/lib/ai-catalog";
import { getCollection } from "@/lib/schema";
import { describeForm, localAnswer } from "@/lib/bulle";
import { STATION_MAP } from "@/lib/lines";
import { uid } from "@/lib/format";
import Icon from "./Icon";

const N = 16;
const SIZE = 74;
const R = 27;

function blobPath(off: number[]): string {
  const pts = off.map((o, i) => {
    const a = (i / N) * Math.PI * 2;
    return [50 + Math.cos(a) * (R + o), 50 + Math.sin(a) * (R + o)];
  });
  // Courbe fermée lisse (Catmull-Rom → Bézier)
  let d = `M${pts[0][0].toFixed(2)},${pts[0][1].toFixed(2)}`;
  for (let i = 0; i < N; i++) {
    const p0 = pts[(i - 1 + N) % N],
      p1 = pts[i],
      p2 = pts[(i + 1) % N],
      p3 = pts[(i + 2) % N];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${c1[0].toFixed(2)},${c1[1].toFixed(2)} ${c2[0].toFixed(2)},${c2[1].toFixed(2)} ${p2[0].toFixed(2)},${p2[1].toFixed(2)}`;
  }
  return d + "Z";
}

const TIPS: { match: (p: string) => boolean; id: string; text: string }[] = [
  { id: "home", match: (p) => p === "/", text: "Coucou ! Cliquez sur **Studio** en haut pour déplacer les blocs de l'accueil comme vous voulez." },
  { id: "list", match: (p) => /^\/[a-z-]+$/.test(p) && !!getCollection(p.slice(1)), text: "Astuce : un **clic droit** sur une ligne ouvre plein de raccourcis (aperçu, actions, Excel…)." },
  { id: "form", match: (p) => /^\/[a-z-]+\/nouveau$/.test(p), text: "Je peux remplir ce formulaire pour vous : dites-moi par exemple « client Café Lumière, 10 kg de Moka »." },
  { id: "visuels", match: (p) => p.startsWith("/visuels"), text: "Choisissez un graphique, puis glissez des champs dans « Axe » et « Valeurs ». C'est comme Power BI, en plus simple !" },
  { id: "valider", match: (p) => p.startsWith("/a-valider"), text: "Ici, tout est déjà préparé : un clic suffit. « Valider les sûres » traite d'un coup ce qui ne présente aucun risque." },
];

const SUGGESTIONS = [
  "Qu'est-ce que je dois faire aujourd'hui ?",
  "Combien ai-je facturé ce mois-ci ?",
  "Quelles factures dois-je relancer ?",
  "Prépare un devis pour Café Lumière : 10 kg de Moka Sidamo",
  "Comment créer un graphique ?",
  "Comment changer les couleurs ?",
];

function renderText(t: string) {
  return t.split("\n").map((line, j) => (
    <p key={j}>{line.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong> : <span key={i}>{p}</span>))}</p>
  ));
}

export default function Blob() {
  const router = useRouter();
  const pathname = usePathname();
  const view = useView();
  const settings = useDB((s) => s.settings);
  const pref = useDB((s) => s.prefs.blob);
  const tipsSeen = useDB((s) => s.prefs.tipsSeen);
  const setPrefs = useDB((s) => s.setPrefs);
  const open = useUI((s) => s.assistantOpen);
  const chat = useUI((s) => s.chat);
  const setChat = useUI((s) => s.setChat);
  const aiEnabled = useUI((s) => s.aiEnabled);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [tip, setTip] = useState<{ id: string; text: string } | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const shineRef = useRef<SVGPathElement>(null);
  const eyesRef = useRef<SVGGElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const phys = useRef({ off: new Array(N).fill(0), vel: new Array(N).fill(0), mx: -999, my: -999, busy: false, drag: null as null | { dx: number; dy: number; sx: number; sy: number; moved: boolean; lx: number; ly: number; t: number }, blink: 0, nextBlink: 3 });

  // Position initiale (bas à droite) ou mémorisée
  useEffect(() => {
    const place = () => {
      const w = window.innerWidth,
        h = window.innerHeight;
      const x = pref.x ?? w - SIZE - 26;
      const y = pref.y ?? h - SIZE - 26;
      setPos({ x: Math.min(Math.max(8, x), w - SIZE - 8), y: Math.min(Math.max(8, y), h - SIZE - 8) });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [pref.x, pref.y]);

  phys.current.busy = busy;

  // Boucle d'animation : ressorts + respiration + regard
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      const p = phys.current;
      const t = now / 1000;
      const el = pathRef.current?.ownerSVGElement;
      const rect = el?.getBoundingClientRect();
      const cx = rect ? rect.left + rect.width / 2 : 0,
        cy = rect ? rect.top + rect.height / 2 : 0;
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        const breath = Math.sin(t * 1.7 + i * 0.4) * 0.9 + Math.sin(t * 0.9 - i * 0.7) * 0.6;
        const wobble = p.busy ? Math.sin(t * 9 + i * 1.3) * 2.6 : 0;
        let target = breath + wobble;
        // La souris « appuie » sur la bulle quand elle s'approche
        if (rect) {
          const px = cx + (Math.cos(a) * (R + 8) * rect.width) / 100,
            py = cy + (Math.sin(a) * (R + 8) * rect.height) / 100;
          const d = Math.hypot(p.mx - px, p.my - py);
          if (d < 34) target -= (34 - d) * 0.18;
        }
        const prev = p.off[(i - 1 + N) % N],
          next = p.off[(i + 1) % N];
        const force = -95 * (p.off[i] - target) - 7.5 * p.vel[i] + 60 * (prev + next - 2 * p.off[i]);
        p.vel[i] += force * dt;
      }
      for (let i = 0; i < N; i++) p.off[i] = Math.max(-11, Math.min(13, p.off[i] + p.vel[i] * dt));
      pathRef.current?.setAttribute("d", blobPath(p.off));
      shineRef.current?.setAttribute("d", blobPath(p.off.map((o) => o * 0.6)));
      // Regard
      if (eyesRef.current && rect) {
        const dx = p.mx - cx,
          dy = p.my - cy;
        const dist = Math.hypot(dx, dy) || 1;
        const k = p.mx < -900 ? 0 : Math.min(1, dist / 220);
        const ex = (dx / dist) * 3.2 * k,
          ey = (dy / dist) * 2.6 * k;
        p.nextBlink -= dt;
        if (p.nextBlink <= 0) {
          p.blink = 0.16;
          p.nextBlink = 2.5 + Math.random() * 4;
        }
        p.blink = Math.max(0, p.blink - dt);
        const sy = p.blink > 0 ? 0.12 : p.busy ? 0.8 : 1;
        eyesRef.current.setAttribute("transform", `translate(${ex.toFixed(2)} ${ey.toFixed(2)}) translate(50 46) scale(1 ${sy}) translate(-50 -46)`);
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    const move = (e: PointerEvent) => {
      phys.current.mx = e.clientX;
      phys.current.my = e.clientY;
    };
    window.addEventListener("pointermove", move);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
    };
  }, []);

  const poke = (strength = 1) => {
    const p = phys.current;
    for (let i = 0; i < N; i++) p.vel[i] += (Math.random() * 2 - 1) * 60 * strength - 30 * strength;
  };

  // Petite astuce contextuelle, une seule fois par type de page
  useEffect(() => {
    if (open || pref.hidden) return;
    const t = TIPS.find((x) => x.match(pathname) && !tipsSeen.includes(x.id));
    if (!t) return;
    const show = setTimeout(() => {
      setTip(t);
      poke(0.7);
    }, 2200);
    const hide = setTimeout(() => setTip(null), 12000);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [pathname, tipsSeen, open, pref.hidden]);

  const dismissTip = () => {
    if (tip) setPrefs({ tipsSeen: [...tipsSeen, tip.id] });
    setTip(null);
  };

  // Glisser-déposer de la bulle
  const onPointerDown = (e: React.PointerEvent) => {
    if (!pos) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    phys.current.drag = { dx: e.clientX - pos.x, dy: e.clientY - pos.y, sx: e.clientX, sy: e.clientY, moved: false, lx: e.clientX, ly: e.clientY, t: performance.now() };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = phys.current.drag;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 5) return;
    d.moved = true;
    const vx = e.clientX - d.lx,
      vy = e.clientY - d.ly;
    d.lx = e.clientX;
    d.ly = e.clientY;
    // Déformation dans le sens du mouvement : la bulle s'étire comme de la gelée
    const p = phys.current;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      p.vel[i] -= (Math.cos(a) * vx + Math.sin(a) * vy) * 5;
    }
    setPos({ x: Math.min(Math.max(4, e.clientX - d.dx), window.innerWidth - SIZE - 4), y: Math.min(Math.max(4, e.clientY - d.dy), window.innerHeight - SIZE - 4) });
  };
  const onPointerUp = () => {
    const d = phys.current.drag;
    phys.current.drag = null;
    if (!d) return;
    if (d.moved && pos) {
      setPrefs({ blob: { ...pref, x: Math.round(pos.x), y: Math.round(pos.y) } });
      poke(1.4);
      return;
    }
    poke(1.2);
    dismissTip();
    if (open) useUI.getState().closeAssistant();
    else useUI.getState().openAssistant();
  };

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight, behavior: "smooth" });
  }, [chat, open]);

  const send = useCallback(
    async (text: string) => {
      const q = text.trim();
      if (!q || busy) return;
      setInput("");
      const userMsg: ChatMessage = { id: uid(), role: "user", text: q };
      const pendingId = uid();
      const history = [...useUI.getState().chat, userMsg];
      setChat(() => [...history, { id: pendingId, role: "assistant", text: "", pending: true }]);
      setBusy(true);
      const form = useUI.getState().form;
      let reply: { reply: string; actions: AiAction[] };
      if (useUI.getState().aiEnabled) {
        try {
          reply = await askAssistant({
            messages: history.slice(-10).map((m) => ({ role: m.role, content: m.text })),
            context: `${aiSnapshot(view, settings)}\n${aiDirectory(view)}`,
            path: pathname,
            form: form ? describeForm(form) : undefined,
          });
        } catch (e) {
          const local = localAnswer(q, view, form);
          reply = { reply: `${local.reply}\n(L'IA n'a pas répondu : ${(e as Error).message.replace(/\.$/, "")}. Réponse calculée sur place.)`, actions: local.actions };
        }
      } else reply = localAnswer(q, view, form);
      setChat((prev) => prev.map((m) => (m.id === pendingId ? { ...m, text: reply.reply, actions: reply.actions, pending: false } : m)));
      setBusy(false);
      poke(0.9);
      // Remplissage direct quand une seule action « remplir » est proposée
      const fills = reply.actions.filter((a) => a.type === "fill");
      if (fills.length === 1 && reply.actions.length === 1) runAction(fills[0]);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [busy, pathname, settings, setChat, view],
  );

  // Question transmise par la recherche ou un menu
  const ask = useUI((s) => s.askQueue);
  useEffect(() => {
    if (!ask) return;
    const q = useUI.getState().consumeAsk();
    if (q) void send(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask]);

  const runAction = (a: AiAction) => {
    const ui = useUI.getState();
    if (a.type === "fill" && a.collection) {
      if (ui.form?.collection === a.collection) {
        ui.requestFill({ collection: a.collection, fields: a.fields || [], lines: a.lines });
        ui.toast("Bulle a rempli le formulaire : vérifiez puis enregistrez", "success");
        return;
      }
      a = { ...a, type: "create" };
    }
    if (a.type === "create" && a.collection && getCollection(a.collection) && !getCollection(a.collection)?.noCreate) {
      setPrefill({ collection: a.collection, fields: a.fields || [], lines: a.lines });
      router.push(`/${a.collection}/nouveau?ia=1`);
      return;
    }
    if (a.type === "highlight" && a.path) {
      const st = STATION_MAP[a.path];
      ui.setSpotlight(a.path);
      document.querySelector(`[data-station="${a.path}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
      if (st) setTimeout(() => router.push(st.href), 900);
      return;
    }
    if (a.path && a.path.startsWith("/")) router.push(a.path);
  };

  if (!pos) return null;
  if (pref.hidden && !open) return null;

  const panelW = Math.min(390, typeof window !== "undefined" ? window.innerWidth - 24 : 390);
  const panelH = Math.min(580, typeof window !== "undefined" ? window.innerHeight - SIZE - 48 : 580);
  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const panelLeft = Math.min(Math.max(12, pos.x + SIZE - panelW), vw - panelW - 12);
  const above = pos.y > panelH + 20;
  const panelTop = above ? pos.y - panelH - 10 : pos.y + SIZE + 10;

  return (
    <>
      {open && (
        <aside className="bulle-panel" style={{ left: panelLeft, top: panelTop, width: panelW, height: panelH }} aria-label="Bulle, assistante">
          <div className="bulle-head">
            <span className="grow">
              <b>{pref.name || "Bulle"}</b>
              <small>{aiEnabled === false ? "Mode hors ligne : je réponds avec vos données locales" : "Votre assistante Nova : je guide, je réponds, je remplis"}</small>
            </span>
            {chat.length > 0 && (
              <button className="btn btn-ghost btn-icon btn-sm" title="Nouvelle conversation" onClick={() => setChat(() => [])}>
                <Icon name="refresh" size={15} />
              </button>
            )}
            <button className="btn btn-ghost btn-icon btn-sm" onClick={() => useUI.getState().closeAssistant()} aria-label="Fermer">
              <Icon name="x" size={16} />
            </button>
          </div>
          <div className="bulle-body" ref={bodyRef}>
            {chat.length === 0 && (
              <div className="col gap-16">
                <div className="msg ai">
                  {renderText(`Bonjour ${settings.user.name.split(" ")[0]} ! Je suis **${pref.name || "Bulle"}**. Posez-moi une question sur l'entreprise, demandez-moi de vous guider, ou de remplir un document à votre place.`)}
                </div>
                <div className="suggestions">
                  {SUGGESTIONS.map((s) => (
                    <button key={s} onClick={() => void send(s)}>
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {chat.map((m) => (
              <div key={m.id} className={`msg ${m.role === "user" ? "user" : "ai"}`}>
                {m.pending ? (
                  <span className="typing">
                    <i />
                    <i />
                    <i />
                  </span>
                ) : (
                  renderText(m.text)
                )}
                {!!m.actions?.length && (
                  <div className="msg-actions">
                    {m.actions.map((a, i) => (
                      <button key={i} className={`btn btn-sm ${a.type === "create" || a.type === "fill" ? "btn-primary" : ""}`} onClick={() => runAction(a)}>
                        <Icon name={a.type === "create" ? "plus" : a.type === "fill" ? "wand-sparkles" : a.type === "highlight" ? "eye" : "arrow-right"} size={13} />
                        {a.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
          <form
            className="bulle-input"
            onSubmit={(e) => {
              e.preventDefault();
              void send(input);
            }}
          >
            <textarea
              value={input}
              rows={1}
              placeholder="Demandez-moi n'importe quoi…"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send(input);
                }
              }}
              autoFocus
            />
            <button className="btn btn-primary btn-icon" type="submit" disabled={busy || !input.trim()} aria-label="Envoyer">
              <Icon name="send" size={15} />
            </button>
          </form>
        </aside>
      )}
      {tip && !open && (
        <div className="bulle-tip" style={{ left: Math.min(Math.max(12, pos.x + SIZE - 280), vw - 292), top: pos.y > 140 ? pos.y - 96 : pos.y + SIZE + 10 }} onClick={dismissTip}>
          {renderText(tip.text)}
          <span className="tiny faint">Cliquez pour fermer</span>
        </div>
      )}
      <div
        className={`bulle ${busy ? "busy" : ""} ${open ? "open" : ""}`}
        style={{ left: pos.x, top: pos.y, width: SIZE, height: SIZE }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          useUI.getState().openMenu(e.clientX, e.clientY, [
            { label: open ? "Fermer la discussion" : "Discuter avec moi", icon: "message-circle", run: () => (open ? useUI.getState().closeAssistant() : useUI.getState().openAssistant()) },
            { label: "Remettre à sa place", icon: "rotate-cw", run: () => setPrefs({ blob: { ...pref, x: null, y: null } }) },
            { label: "Revoir les astuces", icon: "help", run: () => setPrefs({ tipsSeen: [] }) },
            { label: "Me cacher (Ctrl J pour me rappeler)", icon: "eye-off", run: () => (useUI.getState().closeAssistant(), setPrefs({ blob: { ...pref, hidden: true } })) },
          ], pref.name || "Bulle");
        }}
        role="button"
        tabIndex={0}
        aria-label={`Ouvrir ${pref.name || "Bulle"}, l'assistante`}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            poke();
            useUI.getState().openAssistant();
          }
        }}
      >
        <svg viewBox="0 0 100 100" width={SIZE} height={SIZE} aria-hidden="true">
          <defs>
            <radialGradient id="bulle-fill" cx="35%" cy="30%" r="80%">
              <stop offset="0%" style={{ stopColor: "var(--ac-3)" }} />
              <stop offset="45%" style={{ stopColor: "var(--ac-2)" }} />
              <stop offset="100%" style={{ stopColor: "var(--ac)" }} />
            </radialGradient>
            <radialGradient id="bulle-shine" cx="32%" cy="25%" r="45%">
              <stop offset="0%" stopColor="#fff" stopOpacity="0.75" />
              <stop offset="100%" stopColor="#fff" stopOpacity="0" />
            </radialGradient>
          </defs>
          <ellipse cx="50" cy="90" rx="22" ry="4" className="bulle-shadow" />
          <path ref={pathRef} fill="url(#bulle-fill)" />
          <path ref={shineRef} fill="url(#bulle-shine)" />
          <g ref={eyesRef}>
            <ellipse cx="41" cy="46" rx="4.2" ry="5.4" fill="#1e1b2e" />
            <ellipse cx="59" cy="46" rx="4.2" ry="5.4" fill="#1e1b2e" />
            <circle cx="42.3" cy="44.2" r="1.5" fill="#fff" />
            <circle cx="60.3" cy="44.2" r="1.5" fill="#fff" />
          </g>
          <ellipse cx="34" cy="55" rx="4" ry="2.2" fill="#ff8fb8" opacity="0.55" />
          <ellipse cx="66" cy="55" rx="4" ry="2.2" fill="#ff8fb8" opacity="0.55" />
          {busy ? <ellipse cx="50" cy="58" rx="3" ry="3.4" fill="#1e1b2e" /> : <path d="M44 56 Q50 62 56 56" stroke="#1e1b2e" strokeWidth="2.4" fill="none" strokeLinecap="round" />}
        </svg>
        {!open && chat.length === 0 && <span className="bulle-ping" />}
      </div>
    </>
  );
}
