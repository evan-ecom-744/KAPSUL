"use client";
// Page « Documents reçus » : on lâche un fichier, Bulle le lit et prépare les fiches.
// Rien n'est créé sans validation : chaque proposition est relue, modifiable, désactivable.
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { LineKey } from "@/lib/types";
import { db, useDB, useList, useSettings, useView } from "@/lib/store";
import { toast, useUI } from "@/lib/ui";
import { fetchAiStatus, fileToBase64, streamText } from "@/lib/ai-client";
import { aiDirectory } from "@/lib/ai-catalog";
import { getCollection } from "@/lib/schema";
import { fdate, money, parseNumber, round2, todayISO, uid } from "@/lib/format";
import { resolveRelation } from "@/lib/coerce";
import { AI_MAX_BYTES, fileKind, fileSize, imageForAi, saveFile } from "@/lib/files";
import {
  PARTNER_COLLECTIONS,
  TABLE_TARGETS,
  applyProposal,
  guessCollection,
  guessMapping,
  importTable,
  orderProposals,
  proposalTitle,
  readTable,
  type Extraction,
  type ImportResult,
  type Proposal,
  type Table,
} from "@/lib/importer";
import { Badge, Card, PageHead, Pastille, Spinner, lineStyle } from "@/components/bits";
import { Switch } from "@/components/fields/FieldInput";
import LineBar from "@/components/LineBar";
import Icon from "@/components/Icon";

type Stage = "attente" | "lecture" | "revue" | "termine" | "classe" | "erreur";

interface PItem extends Proposal {
  key: string;
  on: boolean;
}

interface Item {
  id: string;
  file: File;
  kind: ReturnType<typeof fileKind>;
  stage: Stage;
  startedAt?: number;
  note?: string;
  error?: string;
  table?: Table;
  collection?: string;
  mapping?: string[];
  updateExisting: boolean;
  extraction?: Extraction;
  proposals?: PItem[];
  result?: ImportResult;
  docId?: string;
}

const ACCEPT = ".pdf,.png,.jpg,.jpeg,.webp,.gif,.csv,.tsv,.xlsx,.xlsm,.txt,.md,.eml";

const EXAMPLES: { icon: string; label: string; to: string; line: LineKey }[] = [
  { icon: "receipt", label: "Facture fournisseur (PDF, photo)", to: "Facture à valider + fournisseur", line: "achats" },
  { icon: "file-text", label: "Bon de commande client", to: "Commande + client + articles", line: "ventes" },
  { icon: "file-spreadsheet", label: "Catalogue produits (Excel)", to: "Articles avec prix et TVA", line: "stock" },
  { icon: "users", label: "Fichier clients (CSV)", to: "Clients dédoublonnés", line: "ventes" },
  { icon: "landmark", label: "Relevé bancaire (CSV)", to: "Paiements entrants / sortants", line: "finance" },
  { icon: "id-card", label: "CV d'un candidat", to: "Candidat dans le recrutement", line: "equipe" },
  { icon: "wallet", label: "Ticket de restaurant, taxi…", to: "Note de frais", line: "equipe" },
];

const KIND_ICON: Record<string, string> = { pdf: "file-text", image: "image", table: "file-spreadsheet", text: "file", other: "file" };

const DOC_KINDS = ["facture_fournisseur", "facture_client", "devis", "bon_commande", "bon_livraison", "contrat", "justificatif", "cv", "tableau", "autre"];

function errMsg(e: unknown): string {
  if (e instanceof DOMException && e.name === "AbortError") return "Lecture annulée";
  return e instanceof Error ? e.message : String(e);
}

/** Extrait le JSON d'une réponse streamée (espaces de maintien de connexion tolérés). */
function parseJSON<T>(raw: string): T {
  const err = raw.indexOf("[[ERREUR]]");
  if (err >= 0) throw new Error(raw.slice(err + 10).trim() || "Lecture impossible");
  const a = raw.indexOf("{");
  const b = raw.lastIndexOf("}");
  if (a < 0 || b < a) throw new Error("Réponse de l'IA illisible");
  return JSON.parse(raw.slice(a, b + 1)) as T;
}

export default function DepotPage() {
  const settings = useSettings();
  const view = useView();
  const docs = useList("documents");
  const dropped = useUI((s) => s.droppedFiles);
  const aiEnabled = useUI((s) => s.aiEnabled);
  const [items, setItems] = useState<Item[]>([]);
  const [over, setOver] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const inputRef = useRef<HTMLInputElement>(null);
  const ctrls = useRef(new Map<string, AbortController>());
  const itemsRef = useRef<Item[]>([]);
  itemsRef.current = items;

  const patch = (id: string, p: Partial<Item>) => setItems((list) => list.map((it) => (it.id === id ? { ...it, ...p } : it)));

  const aiOn = async (): Promise<boolean> => {
    const cur = useUI.getState().aiEnabled;
    if (cur !== null) return cur;
    const v = await fetchAiStatus();
    useUI.getState().setAiEnabled(v);
    return v;
  };

  // ——— Lecture d'un fichier ———
  const run = async (it: Item) => {
    const { file, kind } = it;
    if (kind === "table") {
      patch(it.id, { stage: "lecture", startedAt: Date.now() });
      try {
        const table = await readTable(file);
        if (!table.rows.length) throw new Error("Le tableau ne contient aucune ligne.");
        let collection = guessCollection(table.headers, file.name)[0].collection;
        let mapping = guessMapping(collection, table.headers);
        let note = "Colonnes reconnues automatiquement. Vérifiez la correspondance avant d'importer.";
        if (await aiOn()) {
          try {
            const sample = [table.headers, ...table.rows.slice(0, 12)].map((r) => r.join(" | ")).join("\n");
            const raw = await streamText("/api/ai/extract", { mode: "table", fileName: file.name, text: sample, today: todayISO() });
            const ai = parseJSON<{ collection: string; mapping: { column: string; field: string }[]; summary: string }>(raw);
            const def = getCollection(ai.collection);
            if (def && TABLE_TARGETS.includes(ai.collection)) {
              const valid = new Set(def.fields.filter((f) => !f.compute && !f.readonly).map((f) => f.key));
              collection = ai.collection;
              mapping = table.headers.map((h) => {
                const m = ai.mapping.find((x) => x.column.trim() === h.trim());
                return m && valid.has(m.field) ? m.field : "";
              });
              note = ai.summary || "Colonnes reconnues par l'IA.";
            }
          } catch {
            /* on garde la devinette locale */
          }
        }
        patch(it.id, { stage: "revue", table, collection, mapping, note });
      } catch (e) {
        patch(it.id, { stage: "erreur", error: errMsg(e) });
      }
      return;
    }

    if (kind === "pdf" || kind === "image" || kind === "text") {
      if (!(await aiOn())) {
        archive(it, "L'IA n'est pas encore branchée : le fichier est classé dans Documents, sans lecture. Les tableaux CSV / Excel, eux, s'importent sans IA.");
        return;
      }
      if (kind === "pdf" && file.size > AI_MAX_BYTES) {
        archive(it, `Fichier trop lourd pour la lecture IA (${fileSize(file.size)}, maximum 3,5 Mo) : il est classé dans Documents.`);
        return;
      }
      const ctrl = new AbortController();
      ctrls.current.set(it.id, ctrl);
      patch(it.id, { stage: "lecture", startedAt: Date.now(), error: undefined });
      try {
        const payload: Record<string, unknown> = { mode: "document", fileName: file.name, today: todayISO(), company: settings.company.name, context: aiDirectory(db.view()) };
        if (kind === "pdf") Object.assign(payload, { mediaType: "application/pdf", data: await fileToBase64(file) });
        else if (kind === "image") Object.assign(payload, await imageForAi(file));
        else payload.text = (await file.text()).slice(0, 120000);
        const raw = await streamText("/api/ai/extract", payload, undefined, ctrl.signal);
        const ext = parseJSON<Extraction>(raw);
        const records = Array.isArray(ext.records) ? ext.records.filter((r) => getCollection(r.collection) && !getCollection(r.collection)!.noCreate) : [];
        const proposals: PItem[] = orderProposals(records).map((r) => ({ ...r, fields: (r.fields || []).filter((f) => f.value !== ""), lines: r.lines || [], key: uid(), on: true }));
        patch(it.id, { stage: "revue", extraction: { ...ext, records }, proposals, note: ext.summary });
      } catch (e) {
        patch(it.id, { stage: "erreur", error: errMsg(e) });
      } finally {
        ctrls.current.delete(it.id);
      }
      return;
    }
    archive(it, "Ce format n'est pas lu par l'IA : le fichier est classé dans Documents.");
  };

  const addFiles = (files: File[]) => {
    const fresh: Item[] = files.map((file) => ({ id: uid(), file, kind: fileKind(file), stage: "attente", updateExisting: true }));
    setItems((list) => [...fresh, ...list]);
    fresh.forEach((it) => void run(it));
  };

  // Fichiers lâchés n'importe où dans l'application
  useEffect(() => {
    if (!dropped.length) return;
    const files = dropped;
    useUI.getState().setDropped([]);
    addFiles(files);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dropped]);

  const reading = items.some((i) => i.stage === "lecture");
  useEffect(() => {
    if (!reading) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [reading]);

  useEffect(() => {
    const map = ctrls.current;
    return () => map.forEach((c) => c.abort());
  }, []);

  // ——— Enregistrement ———
  const createDoc = (it: Item, extra: Record<string, unknown>) => {
    const doc = db.create("documents", {
      name: it.file.name,
      date: todayISO(),
      mime: it.file.type || it.file.name.split(".").pop()?.toUpperCase() || "",
      size: it.file.size,
      ...extra,
    });
    void saveFile(doc.id, it.file);
    return doc;
  };

  function archive(it: Item, note: string) {
    const kind = it.kind === "table" ? "tableau" : "autre";
    const doc = createDoc(it, { kind });
    patch(it.id, { stage: "classe", note, docId: doc.id });
  }

  const dbl = { create: db.create, update: db.update, view: db.view };

  const commitProposals = (it: Item) => {
    const chosen = (it.proposals || []).filter((p) => p.on);
    const ext = it.extraction;
    const kind = ext && DOC_KINDS.includes(ext.documentKind) ? ext.documentKind : "autre";
    const doc = createDoc(it, { kind, summary: ext?.summary || "", tags: ["import IA"] });
    const res: ImportResult = { created: [], updated: [], skipped: 0, errors: [] };
    for (const p of orderProposals(chosen)) applyProposal(p, dbl, res, Number(settings.invoice.defaultVat) || 20, { sourceDoc: doc.id });
    db.update("documents", doc.id, { links: res.created.map((c) => ({ collection: c.collection, id: c.id, label: c.label })) });
    useDB.getState().log({ verb: "import", collection: "documents", recordId: doc.id, label: `${it.file.name} → ${res.created.length} fiche${res.created.length > 1 ? "s" : ""} créée${res.created.length > 1 ? "s" : ""}` });
    patch(it.id, { stage: "termine", result: res, docId: doc.id });
    toast(res.created.length ? `${res.created.length} fiche${res.created.length > 1 ? "s" : ""} créée${res.created.length > 1 ? "s" : ""} depuis ${it.file.name}` : "Document classé", res.errors.length ? "warning" : "success");
  };

  const commitTable = (it: Item) => {
    if (!it.table || !it.collection || !it.mapping) return;
    const def = getCollection(it.collection)!;
    const doc = createDoc(it, { kind: "tableau", summary: `Import de ${it.table.rows.length} lignes vers « ${def.label} ».`, tags: ["import"] });
    const res = importTable(it.collection, it.table, it.mapping, dbl, { updateExisting: it.updateExisting, extra: { sourceDoc: doc.id } });
    db.update("documents", doc.id, { links: res.created.slice(0, 200).map((c) => ({ collection: c.collection, id: c.id, label: c.label })) });
    useDB.getState().log({ verb: "import", collection: it.collection, recordId: doc.id, label: `${it.file.name} → ${res.created.length} ${def.label.toLowerCase()}` });
    patch(it.id, { stage: "termine", result: res, docId: doc.id });
    toast(`${res.created.length} créé${res.created.length > 1 ? "s" : ""}, ${res.updated.length} complété${res.updated.length > 1 ? "s" : ""}`, res.errors.length ? "warning" : "success");
  };

  const cancel = (it: Item) => {
    ctrls.current.get(it.id)?.abort();
  };
  const remove = (it: Item) => {
    cancel(it);
    setItems((list) => list.filter((x) => x.id !== it.id));
  };

  const recentDocs = useMemo(() => [...docs].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 8), [docs]);

  return (
    <div className="depot" style={lineStyle("bureau")}>
      <PageHead
        line="bureau"
        eyebrow="Pilotage · IA"
        title="Déposez. L'IA lit, vous validez."
        subtitle="Factures, bons de commande, catalogues, relevés, CV… Glissez n'importe quel fichier, n'importe où dans l'application : il arrive ici, est lu, et les fiches sont préparées pour vous."
      />
      <LineBar line="bureau" here="depot" />

      <div className="depot-grid">
        <div
          className={`dropzone ${over ? "over" : ""}`}
          role="button"
          tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={() => setOver(false)}
        >
          <div className="dock-icon">
            <Icon name="inbox" size={30} />
          </div>
          <div className="title-md" style={{ marginTop: 14 }}>
            Lâchez vos fichiers ici
          </div>
          <p className="muted" style={{ margin: "6px auto 14px", maxWidth: 460 }}>
            ou cliquez pour les choisir. PDF, photos (JPG, PNG), tableaux (CSV, Excel), textes.
          </p>
          <div className="row center gap-6 wrap">
            {aiEnabled ? (
              <Badge tone="success">Lecture IA active</Badge>
            ) : aiEnabled === false ? (
              <Badge tone="warning">IA non branchée : tableaux seulement</Badge>
            ) : (
              <Badge>Vérification de l&apos;IA…</Badge>
            )}
            <Badge tone="neutral" dot={false}>
              Fichiers gardés sur cet appareil
            </Badge>
          </div>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={ACCEPT}
            hidden
            onChange={(e) => {
              const files = Array.from(e.target.files || []);
              e.target.value = "";
              if (files.length) addFiles(files);
            }}
          />
        </div>

        <Card title="Ce que l'IA sait en faire" icon="wand-sparkles" className="depot-examples">
          <div className="col gap-6">
            {EXAMPLES.map((ex) => (
              <div key={ex.label} className="ex-row" style={lineStyle(ex.line)}>
                <span className="ex-icon">
                  <Icon name={ex.icon} size={16} />
                </span>
                <span className="grow">
                  <span className="strong small">{ex.label}</span>
                  <span className="tiny muted" style={{ display: "block" }}>
                    → {ex.to}
                  </span>
                </span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {items.length > 0 && (
        <section className="col gap-14" style={{ marginTop: 26 }}>
          <div className="row between">
            <h2 className="title-md">Arrivées</h2>
            {items.every((i) => i.stage !== "lecture") && (
              <button className="btn btn-ghost btn-sm" onClick={() => setItems((l) => l.filter((i) => i.stage !== "termine" && i.stage !== "classe"))}>
                Effacer les arrivées traitées
              </button>
            )}
          </div>
          {items.map((it) => (
            <Parcel
              key={it.id}
              it={it}
              now={now}
              onPatch={(p) => patch(it.id, p)}
              onCommitProposals={() => commitProposals(it)}
              onCommitTable={() => commitTable(it)}
              onArchive={() => archive(it, "Classé dans Documents sans créer de fiche.")}
              onRetry={() => void run(it)}
              onCancel={() => cancel(it)}
              onRemove={() => remove(it)}
            />
          ))}
        </section>
      )}

      <Card
        title="Derniers documents classés"
        icon="folder-open"
        style={{ marginTop: 26 }}
        actions={
          <Link href="/documents" className="btn btn-sm">
            Toute la bibliothèque
          </Link>
        }
      >
        {recentDocs.length ? (
          <div className="col">
            {recentDocs.map((d) => (
              <Link key={d.id} href={`/documents/${d.id}`} className="feed-item">
                <Icon name="file-text" size={16} />
                <span className="grow ellipsis">
                  <span className="strong">{d.name}</span>
                  {d.summary && <span className="muted small"> — {String(d.summary).slice(0, 110)}</span>}
                </span>
                <span className="tiny muted nowrap">{fdate(d.date)}</span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="muted small">Aucun document pour l&apos;instant. Le premier fichier déposé apparaîtra ici.</p>
        )}
      </Card>
      <p className="tiny muted" style={{ marginTop: 14 }}>
        Confidentialité : les fichiers restent dans ce navigateur. Pour la lecture IA, le contenu est envoyé ponctuellement au modèle puis n&apos;est pas conservé par l&apos;application. {view.list("documents").length} document(s) dans la bibliothèque.
      </p>
    </div>
  );
}

// ——— Un fichier dans le convoi ———
const STEPS = ["Reçu", "Lu", "Vérifié", "Créé"];
function stepIndex(stage: Stage): number {
  switch (stage) {
    case "attente":
      return 0;
    case "lecture":
      return 1;
    case "revue":
      return 2;
    case "termine":
    case "classe":
      return 4;
    default:
      return 1;
  }
}

function Parcel({
  it,
  now,
  onPatch,
  onCommitProposals,
  onCommitTable,
  onArchive,
  onRetry,
  onCancel,
  onRemove,
}: {
  it: Item;
  now: number;
  onPatch: (p: Partial<Item>) => void;
  onCommitProposals: () => void;
  onCommitTable: () => void;
  onArchive: () => void;
  onRetry: () => void;
  onCancel: () => void;
  onRemove: () => void;
}) {
  const step = stepIndex(it.stage);
  const secs = it.startedAt ? Math.max(0, Math.round((now - it.startedAt) / 1000)) : 0;
  return (
    <article className={`parcel stage-${it.stage}`} style={lineStyle("bureau")}>
      <header className="parcel-head">
        <span className="parcel-icon">
          <Icon name={KIND_ICON[it.kind]} size={18} />
        </span>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="strong ellipsis">{it.file.name}</div>
          <div className="tiny muted">
            {fileSize(it.file.size)} · {it.kind === "table" ? "tableau" : it.kind === "pdf" ? "PDF" : it.kind === "image" ? "image" : it.kind === "text" ? "texte" : "fichier"}
          </div>
        </div>
        <ol className="ptrack" aria-label="Avancement">
          {STEPS.map((s, i) => (
            <li key={s} className={i < step ? "done" : i === step ? "current" : ""}>
              <span className="dot" />
              <span className="lbl">{s}</span>
            </li>
          ))}
        </ol>
        <button className="btn btn-icon btn-ghost" title="Retirer" onClick={onRemove}>
          <Icon name="x" size={16} />
        </button>
      </header>

      <div className="parcel-body">
        {it.stage === "attente" && <p className="muted small">En attente…</p>}

        {it.stage === "lecture" && (
          <div className="row gap-10 reading">
            <span className="loader-bar" style={{ width: 120 }} aria-hidden />
            <div className="grow">
              <div className="strong">{it.kind === "table" ? "Lecture du tableau…" : "L'IA lit le document…"}</div>
              <div className="small muted">
                {secs > 0 ? `${secs} s` : ""}
                {it.kind !== "table" && secs > 8 ? " · lecture complète, montants et lignes compris : comptez 20 à 60 s" : ""}
              </div>
            </div>
            {it.kind !== "table" && (
              <button className="btn btn-sm" onClick={onCancel}>
                Annuler
              </button>
            )}
          </div>
        )}

        {it.stage === "erreur" && (
          <div className="col gap-8">
            <div className="alert-item tone-danger">
              <Icon name="triangle" size={16} />
              <span>{it.error}</span>
            </div>
            <div className="row gap-8">
              <button className="btn btn-sm" onClick={onRetry}>
                Réessayer
              </button>
              <button className="btn btn-sm btn-ghost" onClick={onArchive}>
                Classer sans lecture
              </button>
            </div>
          </div>
        )}

        {it.stage === "revue" && it.proposals && <ProposalsReview it={it} onPatch={onPatch} onCommit={onCommitProposals} onArchive={onArchive} />}
        {it.stage === "revue" && it.table && <TableReview it={it} onPatch={onPatch} onCommit={onCommitTable} />}

        {it.stage === "classe" && (
          <div className="row gap-10">
            <Icon name="folder-open" size={18} />
            <span className="grow small">{it.note}</span>
            {it.docId && (
              <Link className="btn btn-sm" href={`/documents/${it.docId}`}>
                Voir le document
              </Link>
            )}
          </div>
        )}

        {it.stage === "termine" && it.result && <ResultView res={it.result} docId={it.docId} />}
      </div>
    </article>
  );
}

function ResultView({ res, docId }: { res: ImportResult; docId?: string }) {
  const all = [...res.created.map((c) => ({ ...c, verb: "Créé" })), ...res.updated.map((c) => ({ ...c, verb: "Complété" }))];
  return (
    <div className="col gap-10">
      <div className="row gap-8 wrap">
        <Badge tone="success">{res.created.length} créé(s)</Badge>
        {res.updated.length > 0 && <Badge tone="info">{res.updated.length} complété(s)</Badge>}
        {res.skipped > 0 && <Badge tone="neutral">{res.skipped} ignoré(s)</Badge>}
        {res.errors.length > 0 && <Badge tone="warning">{res.errors.length} à revoir</Badge>}
        {docId && (
          <Link className="btn btn-sm" href={`/documents/${docId}`} style={{ marginLeft: "auto" }}>
            Fichier source
          </Link>
        )}
      </div>
      {all.length > 0 && (
        <div className="result-list">
          {all.slice(0, 40).map((c) => {
            const def = getCollection(c.collection);
            return (
              <Link key={`${c.collection}-${c.id}-${c.verb}`} href={`/${c.collection}/${c.id}`} className="result-row" style={lineStyle(def?.line)}>
                {def && <Pastille line={def.line} size="sm" />}
                <span className="tiny muted upper" style={{ width: 74 }}>
                  {c.verb}
                </span>
                <span className="small muted" style={{ width: 150 }}>
                  {def?.singular}
                </span>
                <span className="strong small grow ellipsis">{c.label}</span>
                <Icon name="arrow-right" size={14} />
              </Link>
            );
          })}
          {all.length > 40 && <div className="tiny muted" style={{ padding: "6px 10px" }}>… et {all.length - 40} autres</div>}
        </div>
      )}
      {res.errors.length > 0 && (
        <ul className="small" style={{ margin: 0, paddingLeft: 18, color: "var(--warning-ink, #8a5a00)" }}>
          {res.errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ——— Revue des propositions de l'IA ———
function ProposalsReview({ it, onPatch, onCommit, onArchive }: { it: Item; onPatch: (p: Partial<Item>) => void; onCommit: () => void; onArchive: () => void }) {
  const view = useView();
  const props = it.proposals || [];
  const setP = (key: string, fn: (p: PItem) => PItem) => onPatch({ proposals: props.map((p) => (p.key === key ? fn(p) : p)) });
  const count = props.filter((p) => p.on).length;
  const warnings = it.extraction?.warnings || [];
  return (
    <div className="col gap-12">
      {it.extraction?.summary && (
        <div className="ai-summary">
          <span className="mini-bulle" aria-hidden />
          <div>
            <div className="tiny upper strong muted">Lu par l&apos;IA</div>
            <div>{it.extraction.summary}</div>
          </div>
        </div>
      )}
      {warnings.length > 0 && (
        <div className="col gap-4">
          {warnings.map((w) => (
            <div key={w} className="alert-item tone-warning small">
              <Icon name="triangle" size={14} />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}
      {props.length === 0 && <p className="muted small">Aucune fiche à créer n&apos;a été trouvée dans ce fichier. Vous pouvez le classer tel quel.</p>}
      {props.map((p) => {
        const def = getCollection(p.collection);
        if (!def) return null;
        const title = proposalTitle(p);
        const known = PARTNER_COLLECTIONS.includes(p.collection) ? resolveRelation(p.collection, title, view) : undefined;
        const ht = p.lines.reduce((s, l) => s + parseNumber(l.qty ?? 1) * parseNumber(l.price ?? 0), 0);
        return (
          <div key={p.key} className={`proposal ${p.on ? "" : "off"}`} style={lineStyle(def.line)}>
            <div className="proposal-head">
              <Pastille line={def.line} size="sm" />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="tiny upper strong muted">
                  {known ? `${def.singular} déjà connu : sera complété` : `${def.feminine ? "Nouvelle" : "Nouveau"} ${def.singular}`}
                </div>
                <div className="strong ellipsis">{title}</div>
              </div>
              {ht > 0 && <span className="num strong small">{money(round2(ht))} HT</span>}
              <Switch checked={p.on} onChange={(v) => setP(p.key, (x) => ({ ...x, on: v }))} />
            </div>
            {p.on && (
              <div className="proposal-body">
                <div className="pf-grid">
                  {p.fields.map((f, i) => {
                    const fd = def.fields.find((x) => x.key === f.key);
                    if (!fd) return null;
                    const long = fd.type === "textarea" || f.value.length > 60;
                    return (
                      <label key={f.key + i} className={`pf ${long ? "wide" : ""}`}>
                        <span className="tiny muted strong">{fd.label}</span>
                        <input
                          className="input"
                          value={f.value}
                          onChange={(e) => setP(p.key, (x) => ({ ...x, fields: x.fields.map((y, j) => (j === i ? { ...y, value: e.target.value } : y)) }))}
                        />
                      </label>
                    );
                  })}
                </div>
                {p.lines.length > 0 && (
                  <div className="table-wrap" style={{ marginTop: 10 }}>
                    <table className="table compact">
                      <thead>
                        <tr>
                          <th>Désignation</th>
                          <th className="right">Qté</th>
                          <th className="right">PU HT</th>
                          <th className="right">TVA</th>
                          <th className="right">Total HT</th>
                        </tr>
                      </thead>
                      <tbody>
                        {p.lines.map((l, i) => (
                          <tr key={i}>
                            <td className="ellipsis">{l.label || l.article}</td>
                            <td className="right num">{String(l.qty ?? 1)}</td>
                            <td className="right num">{money(parseNumber(l.price ?? 0))}</td>
                            <td className="right num">{String(l.vat ?? "")} %</td>
                            <td className="right num strong">{money(round2(parseNumber(l.qty ?? 1) * parseNumber(l.price ?? 0)))}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
      <div className="row end gap-8 wrap">
        <button className="btn btn-ghost" onClick={onArchive}>
          Classer sans rien créer
        </button>
        <button className="btn btn-primary" disabled={!count} onClick={onCommit}>
          <Icon name="check" size={16} />
          Valider et créer {count} fiche{count > 1 ? "s" : ""}
        </button>
      </div>
    </div>
  );
}

// ——— Correspondance des colonnes d'un tableau ———
function TableReview({ it, onPatch, onCommit }: { it: Item; onPatch: (p: Partial<Item>) => void; onCommit: () => void }) {
  const table = it.table!;
  const coll = it.collection!;
  const def = getCollection(coll)!;
  const mapping = it.mapping || [];
  const ranked = useMemo(() => guessCollection(table.headers, it.file.name), [table.headers, it.file.name]);
  const fields = def.fields.filter((f) => !f.compute && !f.readonly && f.type !== "lines" && f.type !== "components");
  const required = def.fields.filter((f) => f.required && !f.compute);
  const missing = required.filter((f) => !mapping.includes(f.key) && !(coll === "employes" && f.key === "firstName" && mapping.includes("lastName")));
  const preview = table.rows.slice(0, 4);
  return (
    <div className="col gap-12">
      {it.note && (
        <div className="ai-summary">
          <span className="mini-bulle" aria-hidden />
          <div>{it.note}</div>
        </div>
      )}
      <div className="row gap-10 wrap">
        <label className="field" style={{ minWidth: 260 }}>
          <span className="field-label">Importer comme</span>
          <select
            className="select"
            value={coll}
            onChange={(e) => onPatch({ collection: e.target.value, mapping: guessMapping(e.target.value, table.headers) })}
          >
            {ranked.map((r) => (
              <option key={r.collection} value={r.collection}>
                {getCollection(r.collection)?.label}
              </option>
            ))}
          </select>
        </label>
        <div className="col" style={{ justifyContent: "flex-end", paddingBottom: 6 }}>
          <span className="small muted">
            {table.rows.length} ligne{table.rows.length > 1 ? "s" : ""} · {table.headers.length} colonnes
          </span>
        </div>
        {PARTNER_COLLECTIONS.includes(coll) && (
          <div style={{ marginLeft: "auto", alignSelf: "flex-end", paddingBottom: 6 }}>
            <Switch checked={it.updateExisting} onChange={(v) => onPatch({ updateExisting: v })} label="Compléter les fiches déjà connues" />
          </div>
        )}
      </div>
      <div className="table-wrap map-table">
        <table className="table compact">
          <thead>
            <tr>
              {table.headers.map((h, i) => (
                <th key={i}>
                  <div className="map-head">
                    <span className="ellipsis" title={h}>
                      {h}
                    </span>
                    <select
                      aria-label={`Champ pour la colonne ${h}`}
                      className={`select ${mapping[i] ? "mapped" : ""}`}
                      value={mapping[i] || ""}
                      onChange={(e) => onPatch({ mapping: mapping.map((m, j) => (j === i ? e.target.value : m === e.target.value && e.target.value ? "" : m)) })}
                    >
                      <option value="">— ignorer —</option>
                      {fields.map((f) => (
                        <option key={f.key} value={f.key}>
                          {f.label}
                          {f.required ? " *" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {preview.map((r, ri) => (
              <tr key={ri}>
                {r.map((c, ci) => (
                  <td key={ci} className={mapping[ci] ? "" : "faint"}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {missing.length > 0 && (
        <div className="alert-item tone-warning small">
          <Icon name="triangle" size={14} />
          <span>Champ obligatoire sans colonne : {missing.map((f) => f.label).join(", ")}. Les lignes concernées seront ignorées.</span>
        </div>
      )}
      <div className="row end gap-8">
        <button className="btn btn-primary" disabled={!mapping.some(Boolean)} onClick={onCommit}>
          <Icon name="check" size={16} />
          Importer {table.rows.length} ligne{table.rows.length > 1 ? "s" : ""} dans {def.label}
        </button>
      </div>
    </div>
  );
}
