"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { Rec } from "@/lib/types";
import { db, useDB, useList, useSettings } from "@/lib/store";
import { verifyAudit, verifySeals, type ChainCheck } from "@/lib/security";
import { unclosedDays } from "@/lib/caisse";
import { downloadWorkbook } from "@/lib/excel";
import { addDays, daysBetween, fdate, money, norm, todayISO } from "@/lib/format";
import { confirmDialog, toast } from "@/lib/ui";
import { PageHead, Badge, Empty } from "@/components/bits";
import Icon from "@/components/Icon";

type Level = "ok" | "warn" | "bad" | "info";
interface Check {
  id: string;
  group: string;
  title: string;
  level: Level;
  detail: string;
  href?: string;
  cta?: string;
  law?: string;
}

const TABS = [
  { key: "controles", label: "Contrôles", icon: "badge-check" },
  { key: "journal", label: "Journal d'audit", icon: "history" },
  { key: "scelles", label: "Documents scellés", icon: "lock" },
  { key: "rgpd", label: "RGPD", icon: "shield" },
  { key: "limites", label: "Ce que l'outil ne fait pas", icon: "info" },
];

const LEVEL_LABEL: Record<Level, string> = { ok: "Conforme", warn: "À surveiller", bad: "À corriger", info: "Information" };
const LEVEL_TONE: Record<Level, "success" | "warning" | "danger" | "info"> = { ok: "success", warn: "warning", bad: "danger", info: "info" };
const LEVEL_ICON: Record<Level, string> = { ok: "check", warn: "alarm", bad: "x", info: "info" };

/** Numérotation continue : détecte les trous et doublons par préfixe-année. */
function numberingGaps(rows: Rec[]): string[] {
  const groups = new Map<string, number[]>();
  for (const r of rows) {
    const m = /^(.*)-(\d+)$/.exec(String(r.number || ""));
    if (!m) continue;
    (groups.get(m[1]) || groups.set(m[1], []).get(m[1])!).push(Number(m[2]));
  }
  const issues: string[] = [];
  for (const [k, ns] of groups) {
    ns.sort((a, b) => a - b);
    for (let i = 1; i < ns.length; i++) {
      if (ns[i] === ns[i - 1]) issues.push(`doublon ${k}-${ns[i]}`);
      else if (ns[i] !== ns[i - 1] + 1) issues.push(`trou entre ${k}-${ns[i - 1]} et ${k}-${ns[i]}`);
    }
    if (ns[0] !== 1) issues.push(`${k} ne commence pas à 1`);
  }
  return issues;
}

function downloadJSON(name: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export default function ConformitePage() {
  const sp = useSearchParams();
  const router = useRouter();
  const tab = TABS.some((t) => t.key === sp.get("onglet")) ? (sp.get("onglet") as string) : "controles";
  const go = (k: string) => router.replace(`/conformite?onglet=${k}`);

  return (
    <div>
      <PageHead
        line="bureau"
        eyebrow="Pilotage · Conformité"
        title="Conformité & sécurité"
        subtitle="Les points de contrôle légaux de votre gestion, vérifiés en continu : facturation, caisse, journal d'audit, données personnelles."
      />
      <div className="tabs">
        {TABS.map((t) => (
          <button key={t.key} className={`tab ${tab === t.key ? "on" : ""}`} onClick={() => go(t.key)}>
            <Icon name={t.icon} size={15} /> {t.label}
          </button>
        ))}
      </div>
      {tab === "controles" && <Controls />}
      {tab === "journal" && <Journal fiche={sp.get("fiche")} />}
      {tab === "scelles" && <Sealed />}
      {tab === "rgpd" && <Rgpd />}
      {tab === "limites" && <Limits />}
    </div>
  );
}

// ——— Contrôles ———
function Controls() {
  const settings = useSettings();
  const users = useDB((s) => s.users);
  const security = useDB((s) => s.security);
  const audit = useDB((s) => s.audit);
  const seals = useDB((s) => s.seals);
  const factures = useList("factures");
  const avoirs = useList("avoirs");
  const tickets = useList("tickets-caisse");
  const clients = useList("clients");
  const contacts = useList("contacts");
  const candidats = useList("candidats");
  const [verified, setVerified] = useState<{ audit: ChainCheck; seals: ChainCheck } | null>(null);

  const checks = useMemo<Check[]>(() => {
    const c = settings.company;
    const out: Check[] = [];
    const today = todayISO();
    // Mentions
    const missing = [
      !c.name && "raison sociale",
      !c.legalForm && "forme juridique",
      !c.siren && "SIREN",
      !c.address && "adresse",
      !c.rcs && c.legalForm !== "EI" && c.legalForm !== "Micro-entreprise" && "RCS",
      !c.capital && ["SAS", "SASU", "SARL", "EURL", "SA"].includes(c.legalForm) && "capital social",
      !c.tva && !settings.invoice.vatExempt && "n° de TVA intracommunautaire",
    ].filter(Boolean) as string[];
    out.push({
      id: "mentions",
      group: "Facturation",
      title: "Mentions obligatoires de l'entreprise",
      level: missing.length ? "bad" : "ok",
      detail: missing.length ? `Il manque : ${missing.join(", ")}. Elles doivent figurer sur chaque facture.` : "Raison sociale, forme, SIREN, RCS, adresse et TVA sont renseignés.",
      href: "/parametres?onglet=entreprise",
      cta: "Compléter",
      law: "Art. 242 nonies A, annexe II du CGI · art. L441-9 C. com.",
    });
    out.push({
      id: "penalites",
      group: "Facturation",
      title: "Conditions de paiement et pénalités de retard",
      level: settings.invoice.latePenalty ? "ok" : "bad",
      detail: settings.invoice.latePenalty
        ? `Délai par défaut ${settings.invoice.paymentTermsDays} jours. Pénalités et indemnité forfaitaire de 40 € imprimées sur chaque facture.`
        : "Aucune mention de pénalités de retard : elle est obligatoire entre professionnels.",
      href: "/parametres?onglet=entreprise",
      cta: "Modifier",
      law: "Art. L441-10 C. com. (délai max. 60 jours, indemnité 40 €)",
    });
    const gaps = [...numberingGaps(factures.filter((f) => f.number)), ...numberingGaps(avoirs.filter((f) => f.number))];
    out.push({
      id: "numerotation",
      group: "Facturation",
      title: "Numérotation continue des factures et avoirs",
      level: gaps.length ? "bad" : "ok",
      detail: gaps.length ? `Anomalies : ${gaps.slice(0, 4).join(" ; ")}.` : `${factures.filter((f) => f.number).length} factures et ${avoirs.filter((f) => f.number).length} avoir(s) numérotés sans trou. Le numéro n'est attribué qu'à l'émission.`,
      law: "Art. 242 nonies A du CGI",
    });
    const drafts = factures.filter((f) => f.status === "brouillon" && f.date && daysBetween(String(f.date), today) > 30);
    out.push({
      id: "brouillons",
      group: "Facturation",
      title: "Brouillons de factures anciens",
      level: drafts.length ? "warn" : "ok",
      detail: drafts.length ? `${drafts.length} brouillon(s) de plus de 30 jours : émettez-les ou supprimez-les.` : "Aucun brouillon en attente depuis plus de 30 jours.",
      href: "/factures?f_status=brouillon",
      cta: "Voir",
    });
    out.push({
      id: "einvoice",
      group: "Facturation",
      title: "Facture électronique (réforme 2026-2027)",
      level: "info",
      detail:
        "Depuis le 1er septembre 2026, toute entreprise doit pouvoir recevoir ses factures via une plateforme agréée (PA). L'émission devient obligatoire pour les PME et TPE au 1er septembre 2027. Nova prépare les données (SIREN client, statut d'acheminement) mais la transmission passe par votre plateforme agréée.",
      law: "Art. 289 bis du CGI · loi de finances 2024 et 2025",
    });
    // Caisse
    const pending = unclosedDays(tickets, true);
    out.push({
      id: "clotures",
      group: "Caisse",
      title: "Clôtures journalières (tickets Z)",
      level: pending.length > 1 ? "bad" : pending.length ? "warn" : "ok",
      detail: pending.length ? `${pending.length} journée(s) avec des ventes non clôturées (${pending.slice(-3).map(fdate).join(", ")}).` : "Toutes les journées passées sont clôturées, avec grand total perpétuel et empreinte chaînée.",
      href: "/caisse",
      cta: "Clôturer",
      law: "Art. 286, I-3° bis du CGI",
    });
    out.push({
      id: "nf525",
      group: "Caisse",
      title: "Certification du logiciel de caisse",
      level: "warn",
      detail:
        "Les tickets sont inaltérables, scellés et clôturés, mais Nova n'est pas certifié NF525 : depuis la loi de finances 2025, l'attestation individuelle de l'éditeur n'est plus admise. Si vous encaissez des particuliers, utilisez une caisse certifiée par un organisme accrédité (AFNOR/Infocert ou LNE) ou faites certifier l'outil.",
      law: "Art. 286, I-3° bis du CGI · BOI-TVA-DECLA-30-10-30",
    });
    // Intégrité
    out.push({
      id: "journal",
      group: "Intégrité",
      title: "Journal d'audit chaîné",
      level: verified ? (verified.audit.ok ? "ok" : "bad") : "info",
      detail: verified ? (verified.audit.ok ? `${verified.audit.count} événements vérifiés : la chaîne SHA-256 est intacte.` : `Chaîne rompue : ${verified.audit.detail}.`) : `${audit.length} événements enregistrés. Lancez la vérification pour contrôler la chaîne.`,
      href: "/conformite?onglet=journal",
      cta: "Ouvrir",
    });
    out.push({
      id: "sceaux",
      group: "Intégrité",
      title: "Scellement des documents fiscaux",
      level: verified ? (verified.seals.ok ? "ok" : "bad") : "info",
      detail: verified ? (verified.seals.ok ? `${verified.seals.count} documents scellés concordent avec leur empreinte.` : `Anomalie : ${verified.seals.detail}.`) : `${seals.length} factures, avoirs, tickets et clôtures scellés.`,
      href: "/conformite?onglet=scelles",
      cta: "Ouvrir",
    });
    const last = security.lastBackup;
    const age = last ? daysBetween(last.slice(0, 10), today) : null;
    out.push({
      id: "sauvegarde",
      group: "Intégrité",
      title: "Sauvegarde des données",
      level: age === null ? "bad" : age > 7 ? "warn" : "ok",
      detail: age === null ? "Aucune sauvegarde téléchargée. Vos données restent dans ce navigateur : exportez-les régulièrement." : `Dernière sauvegarde il y a ${age} jour(s).`,
      href: "/parametres?onglet=donnees",
      cta: "Sauvegarder",
    });
    out.push({
      id: "archivage",
      group: "Intégrité",
      title: "Conservation 10 ans",
      level: "info",
      detail: "Pièces comptables et factures doivent être conservées 10 ans (6 ans pour le contrôle fiscal). Conservez les sauvegardes JSON et l'export Excel annuel sur un support durable.",
      law: "Art. L123-22 C. com. · art. L102 B du LPF",
    });
    // Accès
    const admins = users.filter((u) => u.active && u.role === "admin");
    const noPin = users.filter((u) => u.active && !u.pinHash);
    out.push({
      id: "acces",
      group: "Accès",
      title: "Comptes et codes PIN",
      level: users.length > 1 && noPin.length ? "warn" : !security.lockEnabled ? "warn" : "ok",
      detail: `${users.filter((u) => u.active).length} utilisateur(s) actif(s), ${admins.length} administrateur(s). ${noPin.length ? `${noPin.length} sans code PIN.` : "Tous protégés par un code PIN."} Verrouillage automatique ${security.lockEnabled ? `après ${security.autoLockMinutes} min` : "désactivé"}.`,
      href: "/parametres?onglet=utilisateurs",
      cta: "Gérer",
    });
    // RGPD
    const noConsent = [...clients.filter((c) => c.kind === "particulier"), ...contacts].filter((c) => !c.consent).length;
    const oldCand = candidats.filter((c) => c.stage === "refuse" && daysBetween(String(c.updatedAt || c.createdAt).slice(0, 10), today) > 730);
    const oldProspects = clients.filter((c) => c.status === "prospect" && daysBetween(String(c.updatedAt || c.createdAt).slice(0, 10), today) > 1095);
    out.push({
      id: "consentement",
      group: "Données personnelles",
      title: "Consentement à la prospection",
      level: "info",
      detail: `${noConsent} particulier(s) ou contact(s) n'ont pas donné leur accord : ne leur envoyez pas d'offres commerciales par e-mail ou SMS.`,
      href: "/contacts?f_consent=__vide",
      cta: "Voir",
      law: "Art. L34-5 CPCE · RGPD art. 6 et 7",
    });
    out.push({
      id: "durees",
      group: "Données personnelles",
      title: "Durées de conservation",
      level: oldCand.length || oldProspects.length ? "warn" : "ok",
      detail:
        oldCand.length || oldProspects.length
          ? `${oldCand.length} candidat(s) refusé(s) depuis plus de 2 ans et ${oldProspects.length} prospect(s) inactif(s) depuis plus de 3 ans à purger ou anonymiser.`
          : "Aucune donnée personnelle au-delà des durées recommandées par la CNIL (candidats 2 ans, prospects 3 ans).",
      href: "/conformite?onglet=rgpd",
      cta: "Traiter",
      law: "RGPD art. 5-1-e · référentiels CNIL",
    });
    return out;
  }, [settings, users, security, audit.length, seals.length, factures, avoirs, tickets, clients, contacts, candidats, verified]);

  const score = Math.round((checks.filter((c) => c.level === "ok").length / Math.max(1, checks.filter((c) => c.level !== "info").length)) * 100);
  const bad = checks.filter((c) => c.level === "bad").length;
  const warn = checks.filter((c) => c.level === "warn").length;
  const groups = [...new Set(checks.map((c) => c.group))];

  const runVerify = () => {
    const s = useDB.getState();
    const a = verifyAudit(s.audit);
    const se = verifySeals(s.seals);
    setVerified({ audit: a, seals: se });
    toast(a.ok && se.ok ? "Intégrité vérifiée : aucune altération détectée" : "Anomalie détectée : voir le détail", a.ok && se.ok ? "success" : "danger");
  };

  return (
    <>
      <div className="comp-summary card">
        <div className="comp-score" style={{ ["--p" as string]: score }}>
          <span>{score}%</span>
        </div>
        <div className="grow">
          <div className="title-md">{bad ? `${bad} point(s) à corriger` : warn ? `${warn} point(s) à surveiller` : "Tout est en ordre"}</div>
          <p className="muted">Score calculé sur les contrôles automatiques. Les points « Information » rappellent une obligation que l&apos;outil ne peut pas vérifier seul.</p>
        </div>
        <button className="btn btn-primary" onClick={runVerify}>
          <Icon name="shield" size={15} /> Vérifier l&apos;intégrité
        </button>
      </div>
      {groups.map((g) => (
        <section key={g} className="comp-group">
          <h2 className="comp-group-t">{g}</h2>
          <div className="comp-list">
            {checks
              .filter((c) => c.group === g)
              .map((c) => (
                <div key={c.id} className={`comp-item card lv-${c.level}`}>
                  <span className="comp-ic">
                    <Icon name={LEVEL_ICON[c.level]} size={16} />
                  </span>
                  <div className="grow">
                    <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                      <span className="strong">{c.title}</span>
                      <Badge tone={LEVEL_TONE[c.level]}>{LEVEL_LABEL[c.level]}</Badge>
                    </div>
                    <p className="comp-detail">{c.detail}</p>
                    {c.law && <p className="tiny faint">{c.law}</p>}
                  </div>
                  {c.href && (
                    <Link href={c.href} className="btn btn-sm">
                      {c.cta || "Ouvrir"}
                    </Link>
                  )}
                </div>
              ))}
          </div>
        </section>
      ))}
    </>
  );
}

// ——— Journal d'audit ———
function Journal({ fiche }: { fiche: string | null }) {
  const audit = useDB((s) => s.audit);
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(100);
  const [check, setCheck] = useState<ChainCheck | null>(null);
  const rows = useMemo(() => audit.filter((e) => (!fiche || e.recordId === fiche) && (!q || norm(`${e.label} ${e.user} ${e.action} ${e.changes ?? ""}`).includes(norm(q)))), [audit, fiche, q]);

  const exportX = () =>
    downloadWorkbook(`journal-audit-${todayISO()}`, [
      {
        name: "Journal d'audit",
        head: ["Date", "Utilisateur", "Action", "Objet", "Détail", "Modifications", "Empreinte"],
        rows: rows.map((e) => [new Date(e.at).toLocaleString("fr-FR"), e.user, e.action, e.collection ?? "", e.label, e.changes ?? "", e.hash]),
      },
    ]);

  return (
    <div className="card">
      <div className="card-head">
        <Icon name="history" size={17} />
        <h3>Journal d&apos;audit</h3>
        <span className="muted small">{rows.length} événement(s){fiche ? " pour cette fiche" : ""}</span>
        <div className="row" style={{ marginLeft: "auto", gap: 8 }}>
          {fiche && (
            <Link className="btn btn-sm" href="/conformite?onglet=journal">
              Tout afficher
            </Link>
          )}
          <button className="btn btn-sm" onClick={() => setCheck(verifyAudit(useDB.getState().audit))}>
            <Icon name="shield" size={14} /> Vérifier la chaîne
          </button>
          <button className="btn btn-sm" onClick={exportX}>
            <Icon name="file-spreadsheet" size={14} /> Excel
          </button>
        </div>
      </div>
      <div className="card-body">
        {check && (
          <div className={`notice ${check.ok ? "ok" : "warn"}`} style={{ marginBottom: 12 }}>
            <Icon name={check.ok ? "check" : "alarm"} size={16} />
            {check.ok ? `Chaîne intacte : ${check.count} événements vérifiés un par un.` : `Rupture détectée : ${check.detail}`}
          </div>
        )}
        <div className="search-mini" style={{ maxWidth: 360, marginBottom: 12 }}>
          <Icon name="search" size={15} />
          <input className="input" placeholder="Filtrer le journal…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {rows.length === 0 ? (
          <Empty title="Aucun événement" text="Les créations, modifications, changements de statut, connexions et exports s'inscrivent ici automatiquement." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Utilisateur</th>
                  <th>Action</th>
                  <th>Détail</th>
                  <th>Empreinte</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((e) => (
                  <tr key={e.id}>
                    <td className="nowrap small">{new Date(e.at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</td>
                    <td className="nowrap">{e.user}</td>
                    <td>
                      <span className="badge no-dot">{e.action}</span>
                    </td>
                    <td>
                      {e.collection && e.recordId ? (
                        <Link href={`/${e.collection}/${e.recordId}`} className="link">
                          {e.label}
                        </Link>
                      ) : (
                        e.label
                      )}
                      {e.changes && <div className="tiny muted">{e.changes}</div>}
                    </td>
                    <td className="mono tiny faint">{e.hash.slice(0, 12)}…</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > limit && (
          <button className="btn btn-sm mt-8" onClick={() => setLimit((l) => l + 200)}>
            Afficher plus ({rows.length - limit} restants)
          </button>
        )}
      </div>
    </div>
  );
}

// ——— Documents scellés ———
const SEAL_LABEL: Record<string, string> = { factures: "Facture", avoirs: "Avoir", "tickets-caisse": "Ticket", clotures: "Clôture Z" };
function Sealed() {
  const seals = useDB((s) => s.seals);
  const [kind, setKind] = useState("");
  const [check, setCheck] = useState<ChainCheck | null>(null);
  const rows = [...seals].reverse().filter((s) => !kind || s.coll === kind);
  return (
    <div className="card">
      <div className="card-head">
        <Icon name="lock" size={17} />
        <h3>Documents scellés</h3>
        <div className="chips" style={{ marginLeft: 12 }}>
          <button className={`chip ${!kind ? "on" : ""}`} onClick={() => setKind("")}>
            Tous ({seals.length})
          </button>
          {Object.entries(SEAL_LABEL).map(([k, l]) => (
            <button key={k} className={`chip ${kind === k ? "on" : ""}`} onClick={() => setKind(k)}>
              {l} ({seals.filter((s) => s.coll === k).length})
            </button>
          ))}
        </div>
        <button className="btn btn-sm" style={{ marginLeft: "auto" }} onClick={() => setCheck(verifySeals(useDB.getState().seals))}>
          <Icon name="shield" size={14} /> Vérifier
        </button>
      </div>
      <div className="card-body">
        {check && (
          <div className={`notice ${check.ok ? "ok" : "warn"}`} style={{ marginBottom: 12 }}>
            <Icon name={check.ok ? "check" : "alarm"} size={16} />
            {check.ok ? `${check.count} scellements vérifiés : chaque document correspond à son empreinte.` : check.detail}
          </div>
        )}
        <p className="muted small" style={{ marginBottom: 12 }}>
          À l&apos;émission, chaque document fiscal reçoit une empreinte SHA-256 qui inclut celle du précédent. Toute modification ultérieure du montant, de la date ou du numéro rompt la chaîne et se voit ici.
        </p>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Document</th>
                <th>Date</th>
                <th>Tiers</th>
                <th className="right">TTC</th>
                <th>Scellé le</th>
                <th>Empreinte</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 300).map((s) => (
                <tr key={s.id}>
                  <td>
                    <Link className="link" href={`/${s.coll}/${s.recId}`}>
                      {SEAL_LABEL[s.coll] ?? s.coll} {s.number}
                    </Link>
                  </td>
                  <td className="nowrap">{fdate(s.date)}</td>
                  <td>{s.partner}</td>
                  <td className="right num">{money(s.ttc)}</td>
                  <td className="nowrap small">{new Date(s.at).toLocaleDateString("fr-FR")}</td>
                  <td className="mono tiny faint">{s.hash.slice(0, 16)}…</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ——— RGPD ———
const PERSONAL: { coll: string; label: string; name: (r: Rec) => string; wipe: Record<string, unknown> }[] = [
  { coll: "clients", label: "Client", name: (r) => r.name, wipe: { name: "Client anonymisé", contact: "", email: "", phone: "", address: "", notes: "", consent: false } },
  { coll: "contacts", label: "Contact", name: (r) => `${r.firstName ?? ""} ${r.lastName ?? ""}`.trim(), wipe: { firstName: "", lastName: "Anonymisé", email: "", phone: "", mobile: "", notes: "", consent: false } },
  { coll: "candidats", label: "Candidat", name: (r) => r.name, wipe: { name: "Candidat anonymisé", email: "", phone: "", notes: "", expectedSalary: null } },
  { coll: "employes", label: "Salarié", name: (r) => r.name || `${r.firstName ?? ""} ${r.lastName ?? ""}`.trim(), wipe: {} },
];

const REGISTER = [
  { t: "Gestion des clients et prospects", base: "Contrat · intérêt légitime", data: "Identité, coordonnées, historique commercial", dur: "3 ans après le dernier contact (prospects) · durée de la relation + 5 ans" },
  { t: "Facturation et comptabilité", base: "Obligation légale", data: "Identité, adresse, montants, moyens de paiement", dur: "10 ans" },
  { t: "Gestion du personnel", base: "Obligation légale · contrat", data: "Identité, contrat, congés, notes de frais", dur: "5 ans après le départ (bulletins : 50 ans chez l'employeur recommandé)" },
  { t: "Recrutement", base: "Mesures précontractuelles", data: "CV, coordonnées, évaluations", dur: "2 ans après le dernier contact" },
  { t: "Caisse", base: "Obligation légale", data: "Tickets, client éventuel", dur: "6 ans (contrôle fiscal)" },
];

function Rgpd() {
  const data = useDB((s) => s.data);
  const [q, setQ] = useState("");
  const today = todayISO();
  const found = useMemo(() => {
    if (norm(q).length < 2) return [];
    const out: { coll: string; label: string; rec: Rec; name: string }[] = [];
    for (const p of PERSONAL) {
      for (const r of Object.values(data[p.coll] || {})) {
        const n = p.name(r);
        if (norm(`${n} ${r.email ?? ""} ${r.phone ?? ""}`).includes(norm(q))) out.push({ coll: p.coll, label: p.label, rec: r, name: n });
      }
    }
    return out.slice(0, 30);
  }, [q, data]);

  const oldCand = Object.values(data.candidats || {}).filter((c) => c.stage === "refuse" && daysBetween(String(c.updatedAt || c.createdAt).slice(0, 10), today) > 730);
  const oldProspects = Object.values(data.clients || {}).filter((c) => c.status === "prospect" && daysBetween(String(c.updatedAt || c.createdAt).slice(0, 10), today) > 1095);

  const exportPerson = (coll: string, rec: Rec, name: string) => {
    const related: Record<string, Rec[]> = {};
    for (const [c, map] of Object.entries(data)) {
      const hits = Object.values(map).filter((r) => Object.values(r).includes(rec.id));
      if (hits.length) related[c] = hits;
    }
    downloadJSON(`donnees-${norm(name).replace(/\s+/g, "-") || rec.id}.json`, { exportedAt: new Date().toISOString(), subject: { collection: coll, record: rec }, related });
    useDB.getState().audit_("rgpd.export", `Export RGPD des données de ${name}`, { collection: coll, recordId: rec.id });
    toast("Fichier JSON téléchargé : à transmettre à la personne concernée", "success");
  };

  const anonymize = async (coll: string, rec: Rec, name: string) => {
    const p = PERSONAL.find((x) => x.coll === coll)!;
    if (coll === "employes") return toast("Les données d'un salarié sont soumises à des obligations de conservation : archivez la fiche plutôt que de l'anonymiser.", "warning");
    const ok = await confirmDialog(`Anonymiser « ${name} » ? Les nom, e-mail, téléphone, adresse et notes seront effacés. Les documents comptables liés restent conservés (obligation légale).`);
    if (!ok) return;
    db.update(coll, rec.id, p.wipe);
    useDB.getState().audit_("rgpd.anonymisation", `${p.label} anonymisé (droit à l'effacement)`, { collection: coll, recordId: rec.id });
    toast("Données anonymisées", "success");
  };

  const purge = async () => {
    const ok = await confirmDialog(`Anonymiser ${oldCand.length} candidat(s) refusé(s) depuis plus de 2 ans et ${oldProspects.length} prospect(s) inactif(s) depuis plus de 3 ans ?`);
    if (!ok) return;
    for (const c of oldCand) db.update("candidats", c.id, PERSONAL[2].wipe);
    for (const c of oldProspects) db.update("clients", c.id, PERSONAL[0].wipe);
    useDB.getState().audit_("rgpd.purge", `Purge RGPD : ${oldCand.length} candidat(s), ${oldProspects.length} prospect(s)`);
    toast("Purge effectuée", "success");
  };

  return (
    <div className="grid-2">
      <div className="card">
        <div className="card-head">
          <Icon name="user" size={17} />
          <h3>Demandes des personnes</h3>
        </div>
        <div className="card-body">
          <p className="muted small" style={{ marginBottom: 12 }}>
            Droit d&apos;accès, de portabilité et d&apos;effacement : retrouvez une personne, exportez ses données ou anonymisez-la. Réponse attendue sous un mois.
          </p>
          <div className="search-mini" style={{ marginBottom: 12 }}>
            <Icon name="search" size={15} />
            <input className="input" placeholder="Nom, e-mail ou téléphone…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {found.map((f) => (
            <div key={f.coll + f.rec.id} className="rel-row">
              <span className="badge no-dot">{f.label}</span>
              <Link className="grow link ellipsis" href={`/${f.coll}/${f.rec.id}`}>
                {f.name || "(sans nom)"}
              </Link>
              <button className="btn btn-sm" onClick={() => exportPerson(f.coll, f.rec, f.name)} title="Exporter ses données (JSON)">
                <Icon name="download" size={14} />
              </button>
              <button className="btn btn-sm" onClick={() => anonymize(f.coll, f.rec, f.name)} title="Anonymiser">
                <Icon name="eraser" size={14} />
              </button>
            </div>
          ))}
          {norm(q).length >= 2 && !found.length && <p className="muted small">Aucune personne trouvée.</p>}
        </div>
      </div>
      <div className="card">
        <div className="card-head">
          <Icon name="clock" size={17} />
          <h3>Durées de conservation</h3>
        </div>
        <div className="card-body">
          <div className="rel-row">
            <span className="grow">Candidats refusés depuis plus de 2 ans</span>
            <span className="strong">{oldCand.length}</span>
          </div>
          <div className="rel-row">
            <span className="grow">Prospects sans activité depuis plus de 3 ans</span>
            <span className="strong">{oldProspects.length}</span>
          </div>
          <button className="btn btn-primary mt-16" disabled={!oldCand.length && !oldProspects.length} onClick={purge}>
            <Icon name="eraser" size={15} /> Anonymiser les données expirées
          </button>
          <p className="tiny faint mt-8">Prochaine revue conseillée : {fdate(addDays(today, 90))}.</p>
        </div>
      </div>
      <div className="card" style={{ gridColumn: "1 / -1" }}>
        <div className="card-head">
          <Icon name="book-open" size={17} />
          <h3>Registre des traitements (modèle)</h3>
          <button
            className="btn btn-sm"
            style={{ marginLeft: "auto" }}
            onClick={() =>
              downloadWorkbook("registre-traitements", [
                { name: "Registre", head: ["Traitement", "Base légale", "Données", "Durée de conservation"], rows: REGISTER.map((r) => [r.t, r.base, r.data, r.dur]) },
              ])
            }
          >
            <Icon name="file-spreadsheet" size={14} /> Excel
          </button>
        </div>
        <div className="card-body">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Traitement</th>
                  <th>Base légale</th>
                  <th>Données</th>
                  <th>Conservation</th>
                </tr>
              </thead>
              <tbody>
                {REGISTER.map((r) => (
                  <tr key={r.t}>
                    <td className="strong">{r.t}</td>
                    <td>{r.base}</td>
                    <td className="small">{r.data}</td>
                    <td className="small">{r.dur}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="tiny faint mt-8">Modèle indicatif à adapter à votre activité (art. 30 RGPD). Il ne remplace pas l&apos;avis d&apos;un délégué à la protection des données.</p>
        </div>
      </div>
    </div>
  );
}

// ——— Limites ———
function Limits() {
  const items = [
    {
      t: "Certification de caisse",
      d: "Nova scelle et clôture les tickets mais n'est pas certifié NF525. Pour encaisser des particuliers, la loi exige un logiciel certifié par un organisme accrédité.",
    },
    {
      t: "Facture électronique",
      d: "La réception (depuis le 1er septembre 2026) et l'émission (PME : 1er septembre 2027) passent obligatoirement par une plateforme agréée. Nova prépare les données mais ne transmet pas lui-même.",
    },
    {
      t: "Sécurité des accès",
      d: "Les rôles et codes PIN protègent l'interface. Les données restent stockées dans ce navigateur : sans serveur, un utilisateur averti peut y accéder. Pour plusieurs postes ou des données sensibles, prévoyez une base de données serveur avec authentification.",
    },
    {
      t: "Sauvegarde",
      d: "Vider le navigateur efface les données. Téléchargez une sauvegarde régulièrement (Paramètres › Données) et conservez-la 10 ans.",
    },
    {
      t: "Paie et déclarations sociales",
      d: "Nova suit les salariés, congés et notes de frais mais ne produit ni bulletin de paie ni DSN : utilisez un logiciel de paie ou votre expert-comptable.",
    },
    {
      t: "Conseil juridique",
      d: "Les contrôles et textes cités sont une aide. Faites valider votre organisation par votre expert-comptable ou votre conseil.",
    },
  ];
  return (
    <div className="grid-2">
      {items.map((i) => (
        <div key={i.t} className="card">
          <div className="card-body">
            <div className="row" style={{ gap: 8, marginBottom: 6 }}>
              <Icon name="info" size={16} />
              <span className="strong">{i.t}</span>
            </div>
            <p className="muted">{i.d}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

