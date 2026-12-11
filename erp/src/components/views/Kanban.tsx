"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { CollectionDef, Rec } from "@/lib/types";
import { displayStatus, fieldOf, statusOptions } from "@/lib/schema";
import { db, useView } from "@/lib/store";
import { useActionCtx } from "@/lib/ui";
import { fdateShort, initials, money } from "@/lib/format";
import { recordTitle } from "@/lib/coerce";
import { Badge } from "../bits";

/** Déposer une carte sur une colonne déclenche l'action métier correspondante si elle existe. */
const DROP_ACTIONS: Record<string, Record<string, string>> = {
  livraisons: { expediee: "ship", livree: "delivered" },
  achats: { envoye: "send", recu: "receive", facture: "bill" },
  fabrications: { en_cours: "start", termine: "finish" },
  "notes-de-frais": { approuvee: "approve", remboursee: "refund", refusee: "refuse" },
  candidats: { entretien: "interview", embauche: "hire" },
  opportunites: { gagne: "won", perdu: "lost" },
  conges: { approuve: "approve", refuse: "refuse" },
  sav: { en_cours: "take", resolu: "resolve" },
  taches: { termine: "done" },
};

const PEOPLE_FIELDS = ["assignee", "responsible", "owner", "employe", "manager"];

export default function Kanban({ def, rows }: { def: CollectionDef; rows: Rec[] }) {
  const router = useRouter();
  const view = useView();
  const ctx = useActionCtx();
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const sf = def.statusField!;
  const cols = statusOptions(def);
  const amountF = def.amountField ? fieldOf(def, def.amountField) : undefined;
  const dateF = def.dateField ? fieldOf(def, def.dateField) : undefined;
  const personF = def.fields.find((f) => f.type === "relation" && f.relation === "employes" && PEOPLE_FIELDS.includes(f.key));
  const partnerF = def.fields.find((f) => f.type === "relation" && ["clients", "fournisseurs"].includes(f.relation!));

  const drop = async (status: string) => {
    setOver(null);
    const id = dragId;
    setDragId(null);
    if (!id) return;
    const r = view.get(def.key, id);
    if (!r || r[sf] === status) return;
    const actKey = DROP_ACTIONS[def.key]?.[status];
    const action = actKey ? def.actions?.find((a) => a.key === actKey) : undefined;
    if (action) {
      if (action.when && !action.when(r, view)) {
        ctx.toast(`« ${action.label} » n'est pas possible depuis ce statut`, "warning");
        return;
      }
      await action.run(r, ctx);
      // Certaines actions naviguent : on reste sur le tableau sauf si elles ont créé un document.
      return;
    }
    db.update(def.key, id, { [sf]: status });
  };

  return (
    <div className="kanban">
      {cols.map((c) => {
        const items = rows.filter((r) => r[sf] === c.value);
        const sum = amountF ? items.reduce((s, r) => s + (Number(amountF.compute ? amountF.compute(r, view) : r[amountF.key]) || 0), 0) : 0;
        return (
          <div
            key={c.value}
            className={`kcol ${over === c.value ? "over" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(c.value);
            }}
            onDragLeave={() => setOver((o) => (o === c.value ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              void drop(c.value);
            }}
          >
            <div className="kcol-head">
              <Badge tone={c.tone}>{c.label}</Badge>
              <span className="muted small">{items.length}</span>
              {amountF && sum > 0 && <span className="sum">{money(sum, { round: true })}</span>}
            </div>
            <div className="kcards">
              {items.slice(0, 60).map((r) => {
                const st = displayStatus(def, r, view);
                const person = personF ? view.get("employes", r[personF.key]) : undefined;
                return (
                  <div
                    key={r.id}
                    className={`kcard ${dragId === r.id ? "dragging" : ""}`}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", r.id);
                      e.dataTransfer.effectAllowed = "move";
                      setDragId(r.id);
                    }}
                    onDragEnd={() => setDragId(null)}
                    onClick={() => router.push(`/${def.key}/${r.id}`)}
                  >
                    <div className="kcard-title">{def.title(r, view)}</div>
                    {partnerF && r[partnerF.key] && <div className="muted small mt-8 ellipsis">{recordTitle(partnerF.relation!, view.get(partnerF.relation!, r[partnerF.key]), view)}</div>}
                    {!partnerF && def.subtitle && <div className="muted small mt-8 ellipsis">{def.subtitle(r, view)}</div>}
                    <div className="kcard-meta">
                      {amountF && <strong style={{ color: "var(--ink)" }}>{money(amountF.compute ? amountF.compute(r, view) : r[amountF.key], { round: true })}</strong>}
                      {dateF && r[dateF.key] && <span>{fdateShort(r[dateF.key])}</span>}
                      {st?.value === "retard" && <Badge tone="danger">retard</Badge>}
                      {person && (
                        <span className="avatar sm" style={{ marginLeft: "auto" }} title={`${person.firstName} ${person.lastName}`}>
                          {initials(`${person.firstName} ${person.lastName}`)}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
              {items.length > 60 && <div className="muted small center">+ {items.length - 60} autres</div>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
