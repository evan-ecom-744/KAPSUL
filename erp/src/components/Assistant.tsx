"use client";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useDB, useView } from "@/lib/store";
import { useUI, type AiAction, type ChatMessage } from "@/lib/ui";
import { askAssistant, setPrefill } from "@/lib/ai-client";
import { aiSnapshot, computeKpis, lowStockArticles } from "@/lib/insights";
import { aiDirectory } from "@/lib/ai-catalog";
import { search } from "@/lib/search";
import { getCollection } from "@/lib/schema";
import { money, norm, todayISO, uid, ym } from "@/lib/format";
import type { DBView } from "@/lib/types";
import Icon from "./Icon";

const SUGGESTIONS = [
  "Combien ai-je facturé ce mois-ci ?",
  "Quelles factures dois-je relancer en priorité ?",
  "Quels articles faut-il recommander ?",
  "Prépare un devis pour Café Lumière : 10 kg de Moka Sidamo",
  "Résume ma trésorerie",
];

/** Réponse locale (sans IA) : chiffres clés + itinéraires trouvés par la recherche. */
function localAnswer(q: string, view: DBView): { reply: string; actions: AiAction[] } {
  const n = norm(q);
  const k = computeKpis(view);
  const parts: string[] = [];
  const month = ym(todayISO());
  if (/(factur|chiffre|\bca\b|vendu|ventes)/.test(n)) parts.push(`Chiffre d'affaires facturé ce mois-ci : ${money(k.revenueMonth)} HT (mois précédent : ${money(k.revenuePrevMonth)}).`);
  if (/(encaiss|recu|rentre)/.test(n)) {
    const s = view.list("paiements").filter((p) => p.direction === "entree" && ym(p.date || "") === month).reduce((a, p) => a + (Number(p.amount) || 0), 0);
    parts.push(`Encaissé ce mois-ci : ${money(s)}.`);
  }
  if (/(retard|relanc|impaye|doit)/.test(n)) parts.push(`${k.overdueCount} facture(s) en retard pour ${money(k.overdue)} ; ${money(k.receivable)} restent à encaisser au total.`);
  if (/(stock|rupture|commander|reappro)/.test(n)) {
    const low = lowStockArticles(view);
    parts.push(low.length ? `Sous le seuil d'alerte : ${low.map((a) => a.name).join(", ")}.` : "Aucun article sous le seuil d'alerte.");
  }
  if (/(treso|banque|solde|cash|argent)/.test(n)) parts.push(`Trésorerie disponible : ${money(k.cash)}. Dettes fournisseurs : ${money(k.payable)}.`);
  const results = search(q, view, 4);
  const actions: AiAction[] = results.slice(0, 3).map((r) => ({ label: r.label, type: "navigate", path: r.href }));
  const reply = parts.length
    ? parts.join("\n")
    : results.length
      ? "Voici les itinéraires les plus proches de votre demande :"
      : "Je n'ai pas trouvé d'itinéraire correspondant. Essayez avec un nom de page (factures, stock…) ou de client.";
  return { reply, actions };
}

function renderText(t: string) {
  // Gras **x** minimal, le reste en texte brut.
  return t.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong> : <span key={i}>{p}</span>));
}

export default function Assistant() {
  const router = useRouter();
  const pathname = usePathname();
  const view = useView();
  const settings = useDB((s) => s.settings);
  const chat = useUI((s) => s.chat);
  const setChat = useUI((s) => s.setChat);
  const close = useUI((s) => s.closeAssistant);
  const aiEnabled = useUI((s) => s.aiEnabled);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight, behavior: "smooth" });
  }, [chat]);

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
      let reply: { reply: string; actions: AiAction[] };
      if (useUI.getState().aiEnabled) {
        try {
          reply = await askAssistant({
            messages: history.slice(-10).map((m) => ({ role: m.role, content: m.text })),
            context: `${aiSnapshot(view, settings)}\n${aiDirectory(view)}`,
            path: pathname,
          });
        } catch (e) {
          const local = localAnswer(q, view);
          reply = { reply: `${local.reply}\n\n(L'IA n'a pas répondu : ${(e as Error).message.replace(/\.$/, "")}. Réponse calculée localement.)`, actions: local.actions };
        }
      } else reply = localAnswer(q, view);
      setChat((prev) => prev.map((m) => (m.id === pendingId ? { ...m, text: reply.reply, actions: reply.actions, pending: false } : m)));
      setBusy(false);
    },
    [busy, pathname, settings, setChat, view],
  );

  // Question transmise par la barre « Où allez-vous ? »
  const ask = useUI((s) => s.askQueue);
  useEffect(() => {
    if (!ask) return;
    const q = useUI.getState().consumeAsk();
    if (q) void send(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask]);

  const runAction = (a: AiAction) => {
    if (a.type === "create" && a.collection && getCollection(a.collection) && !getCollection(a.collection)?.noCreate) {
      setPrefill({ collection: a.collection, fields: a.fields || [], lines: a.lines });
      router.push(`/${a.collection}/nouveau?ia=1`);
      return;
    }
    if (a.path && a.path.startsWith("/")) router.push(a.path);
  };

  return (
    <aside className="assistant" aria-label="Assistant IA">
      <div className="assistant-head">
        <span className="ai-orb" />
        <span className="grow">
          <div className="title-md" style={{ color: "#fff", fontSize: 18 }}>
            L&apos;Aiguilleur
          </div>
          <div className="small" style={{ color: "#bdb9ae" }}>
            {aiEnabled === false ? "Mode local : l'IA n'est pas encore branchée" : "Votre assistant : il connaît vos chiffres et vous emmène au bon endroit"}
          </div>
        </span>
        {chat.length > 0 && (
          <button className="btn btn-ghost btn-icon btn-sm" style={{ color: "#fff" }} title="Nouvelle conversation" onClick={() => setChat(() => [])}>
            <Icon name="refresh" size={15} />
          </button>
        )}
        <button className="btn btn-ghost btn-icon btn-sm" style={{ color: "#fff" }} onClick={close} aria-label="Fermer">
          <Icon name="x" size={16} />
        </button>
      </div>
      <div className="assistant-body" ref={bodyRef}>
        {chat.length === 0 && (
          <div className="col gap-16">
            <div className="msg ai">
              Bonjour {settings.user.name.split(" ")[0]} ! Posez-moi une question sur l&apos;entreprise, demandez-moi de préparer un document ou de vous emmener quelque part.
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
              <div style={{ width: 140 }}>
                <div className="train" />
              </div>
            ) : (
              renderText(m.text)
            )}
            {!!m.actions?.length && (
              <div className="msg-actions">
                {m.actions.map((a, i) => (
                  <button key={i} className={`btn btn-sm ${a.type === "create" ? "btn-primary" : ""}`} onClick={() => runAction(a)}>
                    <Icon name={a.type === "create" ? "plus" : "arrow-right"} size={13} />
                    {a.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      <form
        className="assistant-input"
        onSubmit={(e) => {
          e.preventDefault();
          void send(input);
        }}
      >
        <textarea
          value={input}
          rows={1}
          placeholder="Écrivez votre demande…"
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
  );
}
