"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { AppUser, FieldDef, Role } from "@/lib/types";
import { db, useDB, snapshotOf, type Snapshot } from "@/lib/store";
import { useUI, toast, confirmDialog } from "@/lib/ui";
import { buildDemo } from "@/lib/seed";
import { PAYMENT_TERMS, VAT_OPTIONS } from "@/lib/options";
import { timeAgo, todayISO, uid } from "@/lib/format";
import { exportEverything } from "@/lib/excel";
import { THEMES } from "@/lib/themes";
import { MATRIX, MODULE_LABELS, ROLES, removeUser, saveUser, setPin, updateSecurity, type ModuleKey } from "@/lib/security";
import { Card, PageHead, Badge } from "@/components/bits";
import { FieldBlock } from "@/components/fields/FieldInput";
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

const TABS = [
  { key: "entreprise", label: "Entreprise", icon: "building" },
  { key: "apparence", label: "Apparence", icon: "palette" },
  { key: "utilisateurs", label: "Utilisateurs & droits", icon: "users" },
  { key: "donnees", label: "Données & sauvegardes", icon: "database" },
  { key: "ia", label: "Intelligence artificielle", icon: "sparkles" },
];

export default function ParametresPage() {
  const sp = useSearchParams();
  const router = useRouter();
  const tab = TABS.some((x) => x.key === sp.get("onglet")) ? (sp.get("onglet") as string) : "entreprise";
  return (
    <div>
      <PageHead line="bureau" eyebrow="Pilotage · Paramètres" title="Paramètres" subtitle="Identité de l'entreprise, apparence, utilisateurs, sauvegardes : tout se règle ici." />
      <div className="tabs">
        {TABS.map((x) => (
          <button key={x.key} className={`tab ${tab === x.key ? "on" : ""}`} onClick={() => router.replace(`/parametres?onglet=${x.key}`)}>
            <Icon name={x.icon} size={15} /> {x.label}
          </button>
        ))}
      </div>
      {tab === "entreprise" && <Company />}
      {tab === "apparence" && <Appearance />}
      {tab === "utilisateurs" && <Users />}
      {tab === "donnees" && <Data />}
      {tab === "ia" && <AI />}
    </div>
  );
}

// ——— Entreprise ———
function Company() {
  const settings = useDB((s) => s.settings);
  const setSettings = useDB((s) => s.setSettings);
  const [company, setCompany] = useState<Record<string, unknown>>({ ...settings.company });
  const [invoice, setInvoice] = useState<Record<string, unknown>>({ ...settings.invoice });
  const [dirty, setDirty] = useState(false);
  const save = () => {
    setSettings({ company: company as never, invoice: invoice as never });
    useDB.getState().audit_("paramètres", "Identité de l'entreprise ou conditions de facturation modifiées");
    setDirty(false);
    toast("Paramètres enregistrés", "success");
  };
  const grid = (fields: FieldDef[], values: Record<string, unknown>, setter: (v: Record<string, unknown>) => void) => (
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
    </div>
  );
  return (
    <div className="col gap-16" style={{ maxWidth: 980 }}>
      <Card title="Entreprise" icon="building">
        {grid(COMPANY, company, setCompany)}
        <p className="small muted mt-16">Ces informations alimentent automatiquement les mentions légales de vos devis, factures, tickets et exports.</p>
      </Card>
      <Card title="Facturation" icon="receipt">
        {grid(INVOICE, invoice, setInvoice)}
        <p className="small muted mt-16">
          Réforme de la facture électronique : réception obligatoire pour toutes les entreprises depuis le 1er septembre 2026, émission obligatoire pour les PME et micro-entreprises au 1er septembre 2027, via une
          plateforme agréée. Vos factures portent déjà les nouvelles mentions (SIREN du client, nature de l&apos;opération, adresse de livraison, option TVA sur les débits).
        </p>
      </Card>
      {dirty && (
        <div className="save-bar">
          <Icon name="pencil" size={15} />
          <span className="grow small">Modifications non enregistrées</span>
          <button className="btn btn-sm btn-white" onClick={save}>
            <Icon name="save" size={14} /> Enregistrer
          </button>
        </div>
      )}
    </div>
  );
}

// ——— Apparence ———
function Appearance() {
  const prefs = useDB((s) => s.prefs);
  const setPrefs = useDB((s) => s.setPrefs);
  return (
    <div className="col gap-16" style={{ maxWidth: 980 }}>
      <Card title="Couleurs" icon="palette">
        <div className="theme-grid">
          {THEMES.map((th) => (
            <button key={th.key} className={`theme-card ${prefs.theme === th.key ? "on" : ""}`} onClick={() => setPrefs({ theme: th.key })} data-dark={th.dark ? "1" : undefined}>
              <span className="theme-prev" style={{ background: `linear-gradient(120deg, ${th.colors[0]}, ${th.colors[1]} 55%, ${th.colors[2]})` }}>
                <span className="theme-prev-side" />
                <span className="theme-prev-card" />
                <span className="theme-prev-card b" />
              </span>
              <span className="theme-name">
                {th.label}
                {prefs.theme === th.key && <Icon name="check" size={14} />}
              </span>
              <span className="tiny muted">{th.description}</span>
            </button>
          ))}
        </div>
      </Card>
      <Card title="Densité" icon="layout-grid">
        <div className="segmented">
          {(["confort", "compact"] as const).map((d) => (
            <button key={d} className={prefs.density === d ? "on" : ""} onClick={() => setPrefs({ density: d })}>
              {d === "confort" ? "Confortable" : "Compacte"}
            </button>
          ))}
        </div>
        <p className="small muted mt-8">La densité compacte affiche plus de lignes dans les listes, utile sur un petit écran.</p>
      </Card>
      <Card title="Assistante" icon="sparkles">
        <div className="form-grid">
          <FieldBlock field={{ key: "bname", label: "Prénom de l'assistante", type: "text", span: 3 }} value={prefs.blob.name} onChange={(v) => setPrefs({ blob: { ...prefs.blob, name: String(v || "Bulle").slice(0, 20) } })} />
          <FieldBlock field={{ key: "bhide", label: "Masquer la bulle (Ctrl J pour la rappeler)", type: "boolean", span: 3 }} value={prefs.blob.hidden} onChange={(v) => setPrefs({ blob: { ...prefs.blob, hidden: !!v } })} />
        </div>
        <div className="row mt-16" style={{ gap: 8 }}>
          <button className="btn btn-sm" onClick={() => setPrefs({ blob: { ...prefs.blob, x: null, y: null } })}>
            <Icon name="reset" size={14} /> Replacer en bas à droite
          </button>
          <button className="btn btn-sm" onClick={() => setPrefs({ tipsSeen: [] })}>
            <Icon name="lightbulb" size={14} /> Revoir les astuces
          </button>
        </div>
      </Card>
      <Card title="Tableau de bord" icon="layout-dashboard">
        <p className="small muted">Réorganisez les blocs de l&apos;accueil en mode Studio (bouton en haut à droite), ou revenez à la disposition d&apos;origine.</p>
        <button className="btn btn-sm mt-8" onClick={() => setPrefs({ dashboard: null })}>
          <Icon name="reset" size={14} /> Disposition par défaut
        </button>
      </Card>
    </div>
  );
}

// ——— Utilisateurs ———
const ACCESS_LABEL = { write: "Modifier", read: "Consulter", none: "—" } as const;

function Users() {
  const users = useDB((s) => s.users);
  const security = useDB((s) => s.security);
  const me = users.find((u) => u.id === security.currentUserId);
  const isAdmin = me?.role === "admin";
  const [edit, setEdit] = useState<AppUser | null>(null);
  const [pinFor, setPinFor] = useState<string | null>(null);
  const [pin, setPinV] = useState("");
  const [pin2, setPin2] = useState("");

  const trySave = (u: AppUser) => {
    if (!u.name.trim()) return toast("Indiquez un nom", "warning");
    try {
      saveUser({ ...u, name: u.name.trim() });
      setEdit(null);
      toast("Utilisateur enregistré", "success");
    } catch (e) {
      toast((e as Error).message, "danger");
    }
  };
  const tryRemove = async (u: AppUser) => {
    if (!(await confirmDialog(`Supprimer le compte de ${u.name} ?`))) return;
    try {
      removeUser(u.id);
      toast("Compte supprimé", "success");
    } catch (e) {
      toast((e as Error).message, "danger");
    }
  };
  const savePin = () => {
    if (!/^\d{4,8}$/.test(pin)) return toast("Le code doit comporter 4 à 8 chiffres", "warning");
    if (pin !== pin2) return toast("Les deux codes ne correspondent pas", "warning");
    if (/^(\d)\1+$/.test(pin) || "0123456789".includes(pin) || "9876543210".includes(pin)) return toast("Code trop simple : évitez les suites et les répétitions", "warning");
    setPin(pinFor!, pin);
    setPinFor(null);
    setPinV("");
    setPin2("");
    toast("Code PIN enregistré", "success");
  };

  return (
    <div className="col gap-16">
      {!isAdmin && (
        <div className="notice">
          <Icon name="lock" size={16} /> Seul un administrateur peut modifier les comptes et la sécurité.
        </div>
      )}
      <div className="grid-2">
        <Card
          title="Comptes"
          icon="users"
          actions={
            isAdmin ? (
              <button className="btn btn-sm btn-primary" onClick={() => setEdit({ id: `u_${uid()}`, name: "", role: "commercial", active: true })}>
                <Icon name="user-plus" size={14} /> Ajouter
              </button>
            ) : undefined
          }
        >
          {users.map((u) => (
            <div key={u.id} className="user-row">
              <span className="avatar">{u.name.slice(0, 1).toUpperCase()}</span>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="strong ellipsis">
                  {u.name} {u.id === security.currentUserId && <span className="tiny muted">(vous)</span>}
                </div>
                <div className="tiny muted">
                  {ROLES.find((r) => r.value === u.role)?.label} · {u.pinHash ? "Code PIN défini" : "Sans code PIN"}
                  {!u.active && " · désactivé"}
                </div>
              </div>
              {isAdmin && (
                <>
                  <button className="btn btn-sm" onClick={() => setPinFor(u.id)} title="Définir le code PIN">
                    <Icon name="key" size={14} />
                  </button>
                  <button className="btn btn-sm" onClick={() => setEdit(u)} title="Modifier">
                    <Icon name="pencil" size={14} />
                  </button>
                  {u.id !== security.currentUserId && (
                    <button className="btn btn-sm" onClick={() => tryRemove(u)} title="Supprimer">
                      <Icon name="trash" size={14} />
                    </button>
                  )}
                </>
              )}
            </div>
          ))}
          {edit && (
            <div className="inline-form">
              <div className="form-grid">
                <FieldBlock field={{ key: "n", label: "Nom", type: "text", span: 3, required: true }} value={edit.name} onChange={(v) => setEdit({ ...edit, name: String(v ?? "") })} />
                <FieldBlock field={{ key: "e", label: "E-mail", type: "email", span: 3 }} value={edit.email} onChange={(v) => setEdit({ ...edit, email: String(v ?? "") })} />
                <FieldBlock
                  field={{ key: "r", label: "Rôle", type: "select", span: 3, options: ROLES.map((r) => ({ value: r.value, label: r.label })) }}
                  value={edit.role}
                  onChange={(v) => setEdit({ ...edit, role: (v as Role) || "lecture" })}
                />
                <FieldBlock field={{ key: "a", label: "Compte actif", type: "boolean", span: 3 }} value={edit.active} onChange={(v) => setEdit({ ...edit, active: !!v })} />
              </div>
              <p className="tiny muted">{ROLES.find((r) => r.value === edit.role)?.description}</p>
              <div className="row mt-8" style={{ gap: 8 }}>
                <button className="btn btn-sm btn-primary" onClick={() => trySave(edit)}>
                  Enregistrer
                </button>
                <button className="btn btn-sm" onClick={() => setEdit(null)}>
                  Annuler
                </button>
              </div>
            </div>
          )}
          {pinFor && (
            <div className="inline-form">
              <div className="strong">Code PIN de {users.find((u) => u.id === pinFor)?.name}</div>
              <div className="row mt-8" style={{ gap: 8 }}>
                <input className="input num" type="password" inputMode="numeric" autoComplete="new-password" aria-label="Nouveau code PIN" placeholder="4 à 8 chiffres" value={pin} onChange={(e) => setPinV(e.target.value.replace(/\D/g, "").slice(0, 8))} />
                <input className="input num" type="password" inputMode="numeric" autoComplete="new-password" aria-label="Confirmer le code PIN" placeholder="Confirmer" value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, "").slice(0, 8))} />
              </div>
              <div className="row mt-8" style={{ gap: 8 }}>
                <button className="btn btn-sm btn-primary" onClick={savePin}>
                  Enregistrer le code
                </button>
                {users.find((u) => u.id === pinFor)?.pinHash && (
                  <button
                    className="btn btn-sm"
                    onClick={() => {
                      setPin(pinFor, null);
                      setPinFor(null);
                      toast("Code PIN retiré", "success");
                    }}
                  >
                    Retirer le code
                  </button>
                )}
                <button className="btn btn-sm" onClick={() => setPinFor(null)}>
                  Annuler
                </button>
              </div>
            </div>
          )}
        </Card>
        <Card title="Verrouillage" icon="lock">
          <div className="form-grid">
            <FieldBlock
              field={{ key: "lock", label: "Verrouiller l'écran (code PIN obligatoire)", type: "boolean", span: 6 }}
              value={security.lockEnabled}
              onChange={(v) => {
                if (!isAdmin) return toast("Réservé aux administrateurs", "warning");
                if (v && !users.some((u) => u.active && u.pinHash)) return toast("Définissez d'abord un code PIN pour au moins un administrateur", "warning");
                updateSecurity({ lockEnabled: !!v });
              }}
            />
            <FieldBlock
              field={{
                key: "auto",
                label: "Mise en veille automatique",
                type: "select",
                span: 6,
                numeric: true,
                options: [5, 10, 15, 30, 60].map((m) => ({ value: m as unknown as string, label: `Après ${m} minutes d'inactivité` })),
              }}
              value={security.autoLockMinutes}
              onChange={(v) => isAdmin && updateSecurity({ autoLockMinutes: Number(v) || 15 })}
            />
          </div>
          <p className="small muted mt-8">
            Raccourci <span className="kbd">Ctrl</span> <span className="kbd">Maj</span> <span className="kbd">L</span> pour verrouiller immédiatement. Après 3 codes erronés, un délai croissant s&apos;applique.
            Chaque connexion est inscrite au journal d&apos;audit.
          </p>
          <Link href="/conformite?onglet=journal" className="btn btn-sm mt-8">
            <Icon name="history" size={14} /> Journal d&apos;audit
          </Link>
        </Card>
      </div>
      <Card title="Droits par rôle" icon="shield">
        <div className="table-wrap">
          <table className="table matrix">
            <thead>
              <tr>
                <th>Module</th>
                {ROLES.map((r) => (
                  <th key={r.value} className="center">
                    {r.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(Object.keys(MODULE_LABELS) as ModuleKey[]).map((m) => (
                <tr key={m}>
                  <td className="strong">{MODULE_LABELS[m]}</td>
                  {ROLES.map((r) => {
                    const a = MATRIX[r.value][m];
                    return (
                      <td key={r.value} className={`center acc-${a}`}>
                        {a !== "none" && <Icon name={a === "write" ? "pencil" : "eye"} size={13} />} {ACCESS_LABEL[a]}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

// ——— Données ———
function Data() {
  const router = useRouter();
  const state = useDB();
  const [busy, setBusy] = useState(false);
  const last = state.security.lastBackup;

  const backup = () => {
    const snap: Snapshot = snapshotOf(state);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(snap)], { type: "application/json" }));
    a.download = `nova-sauvegarde-${todayISO()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    useDB.setState({ security: { ...useDB.getState().security, lastBackup: new Date().toISOString() } });
    state.audit_("sauvegarde", "Sauvegarde complète téléchargée");
    toast("Sauvegarde téléchargée", "success");
  };
  const restore = async (f: File) => {
    try {
      const snap = JSON.parse(await f.text()) as Snapshot;
      if (!snap.data || !snap.settings || typeof snap.data !== "object") throw new Error();
      if (!(await confirmDialog("Remplacer toutes les données actuelles par cette sauvegarde ?"))) return;
      state.loadSnapshot(snap, { demo: false });
      toast("Sauvegarde restaurée", "success");
      router.push("/");
    } catch {
      toast("Fichier de sauvegarde invalide", "danger");
    }
  };
  const excel = async () => {
    setBusy(true);
    try {
      await exportEverything(db.view(), state.settings.company.name);
      state.audit_("export", "Export Excel complet");
      toast("Classeur Excel téléchargé", "success");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid-2">
      <Card title="Exporter" icon="file-spreadsheet">
        <p className="small muted">Un classeur Excel avec un onglet par module (clients, factures, lignes de factures, stock…), prêt pour votre expert-comptable ou vos tableaux croisés.</p>
        <button className="btn btn-primary mt-16" onClick={excel} disabled={busy}>
          <Icon name="file-spreadsheet" size={15} /> {busy ? "Préparation…" : "Tout exporter vers Excel"}
        </button>
        <p className="tiny faint mt-8">Chaque liste a aussi son bouton Excel, et le clic droit sur une ligne exporte la fiche.</p>
      </Card>
      <Card title="Sauvegardes" icon="database">
        <p className="small muted">
          Vos données sont stockées dans ce navigateur. Téléchargez une sauvegarde chaque semaine et conservez-la (10 ans pour les pièces comptables).
          {last ? ` Dernière sauvegarde : ${timeAgo(last)}.` : " Aucune sauvegarde pour l'instant."}
        </p>
        <div className="row mt-16" style={{ gap: 8, flexWrap: "wrap" }}>
          <button className="btn btn-primary" onClick={backup}>
            <Icon name="download" size={15} /> Télécharger une sauvegarde
          </button>
          <label className="btn">
            <Icon name="upload" size={15} /> Restaurer
            <input type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && void restore(e.target.files[0])} />
          </label>
        </div>
        {!last && (
          <div className="notice warn mt-16">
            <Icon name="alarm" size={16} /> Sans sauvegarde, vider le navigateur effacerait toutes vos données.
          </div>
        )}
      </Card>
      <Card title="Importer" icon="upload">
        <p className="small muted">Glissez un fichier Excel, CSV, PDF ou une photo n&apos;importe où dans Nova : l&apos;IA reconnaît le type de document et crée les fiches pour vous.</p>
        <Link className="btn mt-16" href="/depot">
          <Icon name="wand-sparkles" size={15} /> Ouvrir le dépôt de fichiers
        </Link>
      </Card>
      <Card title="Zone sensible" icon="alert-triangle">
        <div className="col" style={{ gap: 8, alignItems: "flex-start" }}>
          <button
            className="btn"
            onClick={async () => {
              if (!(await confirmDialog("Recharger l'entreprise de démonstration ? Les données actuelles seront remplacées."))) return;
              state.loadSnapshot(buildDemo(), { demo: true });
              toast("Démonstration rechargée", "success");
              router.push("/");
            }}
          >
            <Icon name="reset" size={15} /> Recharger la démonstration
          </button>
          <button
            className="btn btn-danger"
            onClick={async () => {
              if (state.users.find((u) => u.id === state.security.currentUserId)?.role !== "admin") return toast("Réservé aux administrateurs", "warning");
              if (!(await confirmDialog("Effacer TOUTES les données de ce navigateur ? Téléchargez d'abord une sauvegarde : cette action est irréversible."))) return;
              state.wipe();
              router.push("/");
            }}
          >
            <Icon name="trash" size={15} /> Tout effacer
          </button>
        </div>
      </Card>
    </div>
  );
}

// ——— IA ———
function AI() {
  const aiEnabled = useUI((s) => s.aiEnabled);
  const name = useDB((s) => s.prefs.blob.name);
  return (
    <div className="grid-2">
      <Card title="État" icon="sparkles">
        <div className="row">
          {aiEnabled ? <Badge tone="success">Connectée</Badge> : aiEnabled === false ? <Badge tone="warning">Non configurée</Badge> : <Badge>Vérification…</Badge>}
        </div>
        <p className="small muted mt-8">
          {aiEnabled
            ? `${name} répond à vos questions, vous guide, remplit les formulaires ouverts et lit les fichiers déposés (PDF, photos, Excel).`
            : `Sans IA en ligne, ${name} répond en local (chiffres clés, navigation, remplissage simple) et l'import de tableaux Excel/CSV fonctionne. La lecture de PDF et de photos s'active avec l'IA.`}
        </p>
      </Card>
      <Card title="Confidentialité" icon="shield">
        <ul className="small muted bullets">
          <li>Seul le contexte utile à la question est envoyé (page ouverte, formulaire en cours, résumé chiffré).</li>
          <li>Les fichiers déposés sont transmis uniquement pour leur lecture, puis non conservés par Nova.</li>
          <li>Rien n&apos;est créé sans votre validation : l&apos;IA propose, vous confirmez.</li>
          <li>Pensez à mentionner ce sous-traitant dans votre registre RGPD.</li>
        </ul>
      </Card>
    </div>
  );
}
