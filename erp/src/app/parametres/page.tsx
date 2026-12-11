"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { FieldDef } from "@/lib/types";
import { useDB, type Snapshot } from "@/lib/store";
import { useUI, toast } from "@/lib/ui";
import { buildDemo } from "@/lib/seed";
import { PAYMENT_TERMS, VAT_OPTIONS } from "@/lib/options";
import { todayISO } from "@/lib/format";
import { Card, PageHead, lineStyle, Badge } from "@/components/bits";
import { FieldBlock } from "@/components/fields/FieldInput";
import LineBar from "@/components/LineBar";
import Icon from "@/components/Icon";

const t = (key: string, label: string, span: FieldDef["span"] = 3, o: Partial<FieldDef> = {}): FieldDef => ({ key, label, type: "text", span, ...o });

const COMPANY: FieldDef[] = [
  t("name", "Raison sociale", 4, { required: true }),
  t("legalForm", "Forme juridique", 2, { placeholder: "SAS, SARL, EI…" }),
  t("activity", "Activité", 3),
  t("capital", "Capital social", 3, { placeholder: "Ex. 10 000 €" }),
  t("siren", "SIREN", 2),
  t("siret", "SIRET", 2),
  t("naf", "Code NAF", 2),
  t("tva", "N° TVA intracommunautaire", 3),
  t("rcs", "RCS", 3, { placeholder: "RCS Lyon 123 456 789" }),
  t("address", "Adresse", 6),
  t("zip", "Code postal", 2),
  t("city", "Ville", 2),
  t("country", "Pays", 2),
  { key: "email", label: "E-mail", type: "email", span: 3 },
  { key: "phone", label: "Téléphone", type: "phone", span: 3 },
  { key: "website", label: "Site web", type: "url", span: 3 },
  t("bank", "Banque", 3),
  t("iban", "IBAN", 4),
  t("bic", "BIC", 2),
];
const INVOICE: FieldDef[] = [
  { key: "paymentTermsDays", label: "Délai de paiement par défaut", type: "select", options: PAYMENT_TERMS, numeric: true, span: 3 },
  { key: "defaultVat", label: "TVA par défaut", type: "select", options: VAT_OPTIONS, numeric: true, span: 3 },
  { key: "vatExempt", label: "Franchise en base de TVA (art. 293 B du CGI)", type: "boolean", span: 3 },
  { key: "vatOnDebits", label: "Option pour le paiement de la TVA d'après les débits", type: "boolean", span: 3 },
  { key: "latePenalty", label: "Pénalités de retard (mention)", type: "textarea", span: 6 },
  { key: "defaultNote", label: "Message par défaut", type: "text", span: 6 },
  { key: "footer", label: "Pied de page des documents", type: "textarea", span: 6 },
];
const USER: FieldDef[] = [t("name", "Votre nom", 3), t("role", "Votre fonction", 3)];

export default function ParametresPage() {
  const router = useRouter();
  const state = useDB();
  const aiEnabled = useUI((s) => s.aiEnabled);
  const [company, setCompany] = useState<Record<string, unknown>>({ ...state.settings.company });
  const [invoice, setInvoice] = useState<Record<string, unknown>>({ ...state.settings.invoice });
  const [user, setUser] = useState<Record<string, unknown>>({ ...state.settings.user });
  const [dirty, setDirty] = useState(false);

  const save = () => {
    state.setSettings({ company: company as never, invoice: invoice as never, user: user as never });
    setDirty(false);
    toast("Réglages enregistrés", "success");
  };
  const backup = () => {
    const snap: Snapshot = { data: state.data, counters: state.counters, settings: state.settings, activity: state.activity };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(snap)], { type: "application/json" }));
    a.download = `reseau-sauvegarde-${todayISO()}.json`;
    a.click();
    toast("Sauvegarde téléchargée", "success");
  };
  const restore = async (f: File) => {
    try {
      const snap = JSON.parse(await f.text()) as Snapshot;
      if (!snap.data || !snap.settings) throw new Error();
      if (!confirm("Remplacer toutes les données actuelles par cette sauvegarde ?")) return;
      state.loadSnapshot(snap, { demo: false });
      toast("Sauvegarde restaurée", "success");
      router.push("/");
    } catch {
      toast("Fichier de sauvegarde invalide", "danger");
    }
  };

  const section = (title: string, fields: FieldDef[], values: Record<string, unknown>, setter: (v: Record<string, unknown>) => void) => (
    <div className="form-grid">
      {fields.map((f) => (
        <FieldBlock
          key={f.key}
          field={f}
          value={values[f.key]}
          onChange={(v) => {
            setter({ ...values, [f.key]: v });
            setDirty(true);
          }}
        />
      ))}
      <span className="sr-only">{title}</span>
    </div>
  );

  return (
    <div style={lineStyle("bureau")}>
      <PageHead line="bureau" eyebrow="Ligne D · Bureau" title="Réglages" subtitle="L'identité de l'entreprise alimente automatiquement les mentions légales de vos devis, factures et exports." />
      <LineBar line="bureau" here="parametres" />
      <div className="record-layout">
        <div className="col gap-16">
          <Card title="Entreprise" icon="building">
            {section("Entreprise", COMPANY, company, setCompany)}
          </Card>
          <Card title="Facturation" icon="receipt">
            {section("Facturation", INVOICE, invoice, setInvoice)}
            <p className="small muted mt-16">
              Réforme de la facturation électronique : réception obligatoire pour toutes les entreprises au 1er septembre 2026, émission obligatoire pour les PME et micro-entreprises au 1er septembre 2027. Vos
              factures portent déjà les nouvelles mentions (SIREN du client, nature de l&apos;opération, adresse de livraison, option TVA sur les débits).
            </p>
          </Card>
          <Card title="Vous" icon="user">
            {section("Utilisateur", USER, user, setUser)}
          </Card>
          {dirty && (
            <div className="save-bar">
              <Icon name="pencil" size={15} />
              <span className="grow small">Modifications non enregistrées</span>
              <button className="btn btn-sm" style={{ background: "#fff", color: "var(--ink)" }} onClick={save}>
                <Icon name="save" size={14} /> Enregistrer
              </button>
            </div>
          )}
        </div>
        <aside className="record-side">
          <Card title="Intelligence artificielle" icon="sparkles">
            <div className="row">
              <span className="ai-orb light" style={{ width: 28, height: 28 }} />
              {aiEnabled ? <Badge tone="success">Connectée</Badge> : aiEnabled === false ? <Badge tone="warning">Non configurée</Badge> : <Badge>Vérification…</Badge>}
            </div>
            <p className="small muted mt-8">
              {aiEnabled
                ? "L'Aiguilleur répond à vos questions et le Dépôt IA lit vos fichiers. Les données envoyées se limitent au strict nécessaire pour chaque demande."
                : "Sans IA, la recherche « Où allez-vous ? » et l'import de tableaux (CSV, Excel) fonctionnent en local. Une fois l'IA activée sur l'hébergement, la lecture de PDF et d'images s'active."}
            </p>
          </Card>
          <Card title="Sauvegardes" icon="database">
            <p className="small muted">Vos données sont stockées dans ce navigateur. Exportez une sauvegarde régulièrement, ou pour passer sur un autre appareil.</p>
            <div className="actions-list mt-16">
              <button className="btn" onClick={backup}>
                <Icon name="download" size={15} /> Télécharger une sauvegarde
              </button>
              <label className="btn">
                <Icon name="upload" size={15} /> Restaurer une sauvegarde
                <input type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && void restore(e.target.files[0])} />
              </label>
            </div>
          </Card>
          <Card title="Zone de manœuvre" icon="alert-triangle">
            <div className="actions-list">
              <button
                className="btn"
                onClick={() => {
                  if (!confirm("Recharger l'entreprise de démonstration ? Les données actuelles seront remplacées.")) return;
                  state.loadSnapshot(buildDemo(), { demo: true });
                  toast("Démonstration rechargée", "success");
                  router.push("/");
                }}
              >
                <Icon name="reset" size={15} /> Recharger la démo
              </button>
              <button
                className="btn btn-danger"
                onClick={() => {
                  if (!confirm("Effacer TOUTES les données de ce navigateur ? Cette action est irréversible.")) return;
                  state.wipe();
                  router.push("/");
                }}
              >
                <Icon name="trash" size={15} /> Tout effacer
              </button>
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}
