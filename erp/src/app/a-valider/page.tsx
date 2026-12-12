"use client";
// « À valider » : tout ce que Nova a préparé automatiquement. Un clic pour valider ;
// « Valider les sûres » traite d'un coup les éléments sans risque.
import Link from "next/link";
import { useMemo, useState } from "react";
import { useView } from "@/lib/store";
import { useActionCtx } from "@/lib/ui";
import { inboxItems, type InboxItem } from "@/lib/inbox";
import { LINE_MAP } from "@/lib/lines";
import { canWrite } from "@/lib/security";
import type { LineKey } from "@/lib/types";
import { plural } from "@/lib/format";
import { Empty, lineStyle, PageHead } from "@/components/bits";
import Icon from "@/components/Icon";

export default function AValider() {
  const view = useView();
  const ctx = useActionCtx();
  const items = useMemo(() => inboxItems(view), [view]);
  const [mod, setMod] = useState<LineKey | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState(0);
  const modules = [...new Set(items.map((i) => i.module))];
  const shown = mod ? items.filter((i) => i.module === mod) : items;
  const safe = shown.filter((i) => i.safe && i.run && canWrite(i.module));

  const run = async (it: InboxItem) => {
    if (!it.run) return;
    setBusy(it.id);
    try {
      await it.run(ctx);
      setDone((d) => d + 1);
    } finally {
      setBusy(null);
    }
  };

  const runSafe = async () => {
    if (!(await ctx.confirm(`Valider ${plural(safe.length, "élément sans risque", "éléments sans risque")} ? (${safe.map((s) => s.title).join(" ; ")})`))) return;
    for (const it of safe) {
      try {
        await it.run!(ctx);
      } catch {
        /* on continue */
      }
    }
    setDone((d) => d + safe.length);
    ctx.toast(`${safe.length} élément(s) validé(s)`, "success");
  };

  return (
    <div>
      <PageHead
        eyebrow="Pilotage"
        title="À valider"
        subtitle="Nova prépare le travail répétitif : commandes à passer, factures rapprochées, congés sans conflit, abonnements à facturer… Vous n'avez plus qu'à valider."
        actions={
          safe.length > 0 && (
            <button className="btn btn-primary" onClick={() => void runSafe()}>
              <Icon name="check-check" size={15} /> Valider les sûres ({safe.length})
            </button>
          )
        }
      />
      {done > 0 && (
        <div className="notice ok">
          <Icon name="badge-check" size={18} />
          <span className="grow">
            <b>{plural(done, "élément traité", "éléments traités")}</b> pendant cette session. Bravo !
          </span>
        </div>
      )}
      {modules.length > 1 && (
        <div className="facet-tabs">
          <button className={`facet-tab ${!mod ? "on" : ""}`} onClick={() => setMod(null)}>
            <span className="ft-ic">
              <Icon name="layers" size={16} />
            </span>
            <span className="ft-txt">
              <b>Tout</b>
              <small>{items.length}</small>
            </span>
          </button>
          {modules.map((m) => (
            <button key={m} className={`facet-tab ${mod === m ? "on" : ""}`} style={{ ["--fc" as string]: LINE_MAP[m].color } as React.CSSProperties} onClick={() => setMod(mod === m ? null : m)}>
              <span className="ft-ic">
                <Icon name={LINE_MAP[m].icon} size={16} />
              </span>
              <span className="ft-txt">
                <b>{LINE_MAP[m].name}</b>
                <small>{items.filter((i) => i.module === m).length}</small>
              </span>
            </button>
          ))}
        </div>
      )}
      {shown.length === 0 ? (
        <div className="card">
          <Empty title="Tout est à jour" text="Rien n'attend votre validation. Nova vous préviendra dès qu'il y aura quelque chose à faire." />
        </div>
      ) : (
        <div className="inbox">
          {shown.map((it) => (
            <div key={it.id} className="card inbox-card" style={lineStyle(it.module)}>
              <span className="mod-ic big">
                <Icon name={it.icon} size={19} />
              </span>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row gap-6 wrap">
                  <b className="ellipsis">{it.title}</b>
                  {it.tag && <span className="badge tone-success">{it.tag}</span>}
                  {it.safe && <span className="badge tone-accent no-dot">Sans risque</span>}
                </div>
                <div className="muted small">{it.detail}</div>
              </div>
              <Link href={it.href} className="btn btn-ghost btn-sm">
                Voir
              </Link>
              {it.run && canWrite(it.module) ? (
                <button className="btn btn-primary btn-sm" disabled={busy === it.id} onClick={() => void run(it)}>
                  <Icon name="check" size={14} /> {it.actionLabel}
                </button>
              ) : (
                <Link href={it.href} className="btn btn-sm">
                  {it.actionLabel} <Icon name="arrow-right" size={13} />
                </Link>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
