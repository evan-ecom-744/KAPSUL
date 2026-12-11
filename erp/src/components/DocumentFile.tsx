"use client";
// Aperçu du fichier conservé (documents) et lien « importé depuis » (autres fiches).
import { useEffect, useState } from "react";
import Link from "next/link";
import type { Rec } from "@/lib/types";
import { getCollection } from "@/lib/schema";
import { useView } from "@/lib/store";
import { loadFile } from "@/lib/files";
import { Card, Pastille, Spinner } from "./bits";
import Icon from "./Icon";

export function DocumentFilePanel({ rec }: { rec: Rec }) {
  const view = useView();
  const [blob, setBlob] = useState<Blob | null | undefined>(undefined);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    let u: string | null = null;
    void loadFile(rec.id).then((b) => {
      if (!alive) return;
      setBlob(b ?? null);
      if (b) {
        u = URL.createObjectURL(b);
        setUrl(u);
      }
    });
    return () => {
      alive = false;
      if (u) URL.revokeObjectURL(u);
    };
  }, [rec.id]);

  const links = (Array.isArray(rec.links) ? (rec.links as { collection: string; id: string; label: string }[]) : []).filter((l) => view.get(l.collection, l.id));
  const isImage = !!blob?.type.startsWith("image/");
  const isPdf = blob?.type === "application/pdf";

  return (
    <Card title="Fichier" icon="paperclip">
      {blob === undefined ? (
        <Spinner />
      ) : !blob || !url ? (
        <p className="small muted">Le fichier n&apos;est pas disponible sur cet appareil (il a été déposé depuis un autre navigateur ou la sauvegarde ne contient pas les fichiers).</p>
      ) : (
        <div className="col gap-8">
          {isImage && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt={String(rec.name || "Aperçu")} className="doc-preview" />
          )}
          {isPdf && <iframe src={url} title={String(rec.name || "Aperçu PDF")} className="doc-preview" style={{ height: 340 }} />}
          <div className="row gap-8">
            <a className="btn btn-sm" href={url} target="_blank" rel="noreferrer">
              <Icon name="external-link" size={14} /> Ouvrir
            </a>
            <a className="btn btn-sm" href={url} download={String(rec.name || "document")}>
              <Icon name="download" size={14} /> Télécharger
            </a>
          </div>
        </div>
      )}
      {links.length > 0 && (
        <div className="col gap-4" style={{ marginTop: 14 }}>
          <div className="tiny upper strong muted">Fiches créées depuis ce fichier</div>
          {links.slice(0, 30).map((l) => {
            const def = getCollection(l.collection);
            return (
              <Link key={`${l.collection}-${l.id}`} href={`/${l.collection}/${l.id}`} className="row gap-8 small" style={{ padding: "3px 0" }}>
                {def && <Pastille line={def.line} size="sm" />}
                <span className="grow ellipsis">
                  <span className="muted">{def?.singular} · </span>
                  <span className="strong">{l.label}</span>
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </Card>
  );
}

export function SourceDocLink({ docId }: { docId: string }) {
  const view = useView();
  const doc = view.get("documents", docId);
  if (!doc) return null;
  return (
    <div>
      Importé depuis{" "}
      <Link className="strong" href={`/documents/${doc.id}`}>
        {doc.name}
      </Link>
    </div>
  );
}
