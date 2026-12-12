"use client";
import { useEffect, useState } from "react";
import { useUI } from "@/lib/ui";
import { db, useDB, useView } from "@/lib/store";
import { invoiceRemaining } from "@/lib/calc";
import { daysBetween, fdate, money, todayISO } from "@/lib/format";
import type { PromptOptions, Rec } from "@/lib/types";
import { FieldBlock } from "./fields/FieldInput";
import Icon from "./Icon";

function PromptModal({ opts, resolve }: { opts: PromptOptions; resolve: (v: Record<string, unknown> | null) => void }) {
  const [values, setValues] = useState<Record<string, unknown>>(opts.values || {});
  const [tried, setTried] = useState(false);
  const missing = opts.fields.filter((f) => f.required && (values[f.key] === undefined || values[f.key] === ""));
  const submit = () => {
    setTried(true);
    if (missing.length) return;
    resolve(values);
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="modal-head">
        <h2 className="title-lg" style={{ fontSize: 24 }}>
          {opts.title}
        </h2>
        {opts.description && <p className="muted mt-8">{opts.description}</p>}
      </div>
      <div className="modal-body">
        <div className="form-grid">
          {opts.fields.filter((f) => !f.showIf || f.showIf(values)).map((f) => (
            <FieldBlock key={f.key} field={f} value={values[f.key]} onChange={(v) => setValues((s) => ({ ...s, [f.key]: v }))} error={tried && missing.includes(f)} />
          ))}
        </div>
      </div>
      <div className="modal-foot">
        <button type="button" className="btn" onClick={() => resolve(null)}>
          Annuler
        </button>
        <button type="submit" className="btn btn-primary">
          <Icon name="check" size={15} /> {opts.submitLabel || "Valider"}
        </button>
      </div>
    </form>
  );
}

function RelanceModal({ record, onClose }: { record: Rec; onClose: () => void }) {
  const view = useView();
  const settings = useDB((s) => s.settings);
  const inv = view.get("factures", record.id) || record;
  const client = view.get("clients", inv.client);
  const remaining = invoiceRemaining(view, inv);
  const late = Math.max(0, daysBetween(inv.dueDate || todayISO(), todayISO()));
  const level = (Number(inv.reminders) || 0) + 1;
  const tone = level === 1 ? "courtois" : level === 2 ? "ferme" : "mise en demeure";
  const subject = `${level >= 3 ? "Mise en demeure – " : level === 2 ? "Second rappel – " : "Rappel – "}facture ${inv.number}`;
  const greet = client?.contact ? `Bonjour ${client.contact},` : "Bonjour,";
  const bodies: Record<string, string> = {
    courtois: `${greet}\n\nSauf erreur de notre part, la facture ${inv.number} du ${fdate(inv.date)}, d'un montant restant dû de ${money(remaining)}, arrivait à échéance le ${fdate(inv.dueDate)}${late ? ` (il y a ${late} jours)` : ""}.\n\nPourriez-vous nous indiquer la date de règlement prévue ? Si le paiement a déjà été effectué, merci de ne pas tenir compte de ce message.\n\n${settings.company.iban ? `Pour rappel, nos coordonnées bancaires : IBAN ${settings.company.iban}${settings.company.bic ? ` – BIC ${settings.company.bic}` : ""}.\n\n` : ""}Bien cordialement,\n${settings.user.name}\n${settings.company.name}`,
    ferme: `${greet}\n\nMalgré notre précédent rappel, la facture ${inv.number} (reste dû : ${money(remaining)}) demeure impayée à ce jour, ${late} jours après son échéance du ${fdate(inv.dueDate)}.\n\nNous vous remercions de procéder à son règlement sous 8 jours. À défaut, des pénalités de retard ainsi que l'indemnité forfaitaire de 40 € pour frais de recouvrement pourront être appliquées.\n\nCordialement,\n${settings.user.name}\n${settings.company.name}`,
    "mise en demeure": `${greet}\n\nPar la présente, nous vous mettons en demeure de régler la somme de ${money(remaining)} correspondant à la facture ${inv.number} du ${fdate(inv.date)}, échue depuis le ${fdate(inv.dueDate)}.\n\nSans règlement sous 8 jours à compter de la réception de ce courrier, nous serons contraints d'engager une procédure de recouvrement. Des pénalités de retard et une indemnité forfaitaire de 40 € sont exigibles de plein droit.\n\n${settings.user.name}\n${settings.company.name}`,
  };
  const [text, setText] = useState(bodies[tone]);
  useEffect(() => setText(bodies[tone]), [tone]); // eslint-disable-line react-hooks/exhaustive-deps
  const markSent = () => {
    db.update("factures", inv.id, { reminders: level, lastReminder: todayISO() });
    useUI.getState().toast(`Relance n°${level} enregistrée pour ${inv.number}`, "success");
    onClose();
  };
  return (
    <div>
      <div className="modal-head">
        <div className="eyebrow">
          <span className="bar" style={{ background: "var(--l-ventes)" }} /> Relance n°{level} · ton {tone}
        </div>
        <h2 className="title-lg" style={{ fontSize: 24 }}>
          Relancer {client?.name ?? "le client"}
        </h2>
        <p className="muted mt-8">
          {inv.number} · reste {money(remaining)} · {late ? `${late} jours de retard` : "pas encore échue"}
        </p>
      </div>
      <div className="modal-body col">
        <div className="field">
          <label className="field-label">Objet</label>
          <input className="input" aria-label="Objet" value={subject} readOnly />
        </div>
        <div className="field">
          <label className="field-label">Message</label>
          <textarea className="textarea" aria-label="Message" style={{ minHeight: 240 }} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
      </div>
      <div className="modal-foot wrap">
        <button className="btn" onClick={onClose}>
          Fermer
        </button>
        <button
          className="btn"
          onClick={() => {
            void navigator.clipboard?.writeText(`${subject}\n\n${text}`);
            useUI.getState().toast("Message copié", "success");
          }}
        >
          <Icon name="copy" size={14} /> Copier
        </button>
        <a className="btn" href={`mailto:${client?.email ?? ""}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`}>
          <Icon name="mail" size={14} /> Ouvrir dans ma messagerie
        </a>
        <button className="btn btn-primary" onClick={markSent}>
          <Icon name="check" size={14} /> Marquer comme envoyée
        </button>
      </div>
    </div>
  );
}

export default function Modals() {
  const modal = useUI((s) => s.modal);
  const setModal = useUI((s) => s.setModal);
  if (!modal) return null;
  const dismiss = () => {
    if (modal.kind === "prompt") modal.resolve(null);
    if (modal.kind === "confirm") modal.resolve(false);
    setModal(null);
  };
  return (
    <div
      className="modal-wrap"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) dismiss();
      }}
      onKeyDown={(e) => e.key === "Escape" && dismiss()}
    >
      <div className="modal" role="dialog" aria-modal="true">
        {modal.kind === "prompt" && (
          <PromptModal
            opts={modal.opts}
            resolve={(v) => {
              modal.resolve(v);
              setModal(null);
            }}
          />
        )}
        {modal.kind === "confirm" && (
          <div>
            <div className="modal-head">
              <h2 className="title-lg" style={{ fontSize: 22 }}>
                Confirmer
              </h2>
            </div>
            <div className="modal-body">
              <p>{modal.message}</p>
            </div>
            <div className="modal-foot">
              <button className="btn" onClick={dismiss}>
                Annuler
              </button>
              <button
                className="btn btn-primary"
                autoFocus
                onClick={() => {
                  modal.resolve(true);
                  setModal(null);
                }}
              >
                Confirmer
              </button>
            </div>
          </div>
        )}
        {modal.kind === "relance" && <RelanceModal record={modal.record} onClose={() => setModal(null)} />}
      </div>
    </div>
  );
}
