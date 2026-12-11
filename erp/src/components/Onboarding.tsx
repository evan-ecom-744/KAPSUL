"use client";
import { useState } from "react";
import { useDB, type Snapshot } from "@/lib/store";
import { buildDemo } from "@/lib/seed";
import { LINES } from "@/lib/lines";
import { lineStyle } from "./bits";
import Icon from "./Icon";

/** Mini-plan décoratif de l'écran d'accueil. */
function HeroMap() {
  const paths: { d: string; c: string }[] = [
    { d: "M-20 120 H180 L260 200 H520", c: LINES[0].color },
    { d: "M-20 300 H120 L200 220 H340 L420 300 H520", c: LINES[1].color },
    { d: "M200 -20 V140 L260 200 V420", c: LINES[2].color },
    { d: "M60 420 L180 300 H300 L380 220 V-20", c: LINES[3].color },
    { d: "M520 60 H420 L340 140 H200", c: LINES[4].color },
    { d: "M-20 380 H260 L340 300 H520", c: LINES[5].color },
    { d: "M460 420 V260 L380 180", c: LINES[6].color },
  ];
  const stops = [
    [180, 120], [260, 200], [420, 200], [120, 300], [200, 220], [340, 220], [200, 140], [260, 300], [180, 300], [300, 300], [380, 220], [420, 60], [340, 140],
    [260, 380], [340, 300], [460, 260], [380, 180],
  ];
  return (
    <svg viewBox="0 0 500 400" style={{ position: "absolute", inset: 0, width: "100%", height: "72%", opacity: 0.95 }} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {paths.map((p, i) => (
        <path key={i} d={p.d} stroke={p.c} strokeWidth={9} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      ))}
      {stops.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={7} fill="#121212" stroke="#f3f0e8" strokeWidth={3.5} />
      ))}
    </svg>
  );
}

export default function Onboarding() {
  const loadSnapshot = useDB((s) => s.loadSnapshot);
  const startEmpty = useDB((s) => s.startEmpty);
  const [mode, setMode] = useState<"choice" | "own">("choice");
  const [company, setCompany] = useState({ name: "", activity: "", city: "", siren: "" });
  const [user, setUser] = useState("");
  const [busy, setBusy] = useState(false);

  const demo = () => {
    setBusy(true);
    setTimeout(() => loadSnapshot(buildDemo(), { demo: true }), 30);
  };
  const restore = async (f: File) => {
    try {
      const snap = JSON.parse(await f.text()) as Snapshot;
      if (!snap.data || !snap.settings) throw new Error("format");
      loadSnapshot(snap, { demo: false });
    } catch {
      alert("Ce fichier n'est pas une sauvegarde Réseau valide.");
    }
  };

  return (
    <div className="onb">
      <div className="onb-left">
        <HeroMap />
        <div style={{ position: "relative", zIndex: 1 }} className="row">
          <span className="brand-mark" />
          <span className="brand-name" style={{ fontSize: 26 }}>
            Réseau
          </span>
        </div>
        <div style={{ position: "relative", zIndex: 1, marginTop: "auto" }}>
          <h1 className="onb-title">
            Votre entreprise,
            <br />
            enfin sur un plan.
          </h1>
          <p style={{ marginTop: 18, maxWidth: 480, color: "#cfcbc0", fontSize: 16 }}>
            Ventes, achats, stock, atelier, finance, équipe, projets : chaque pôle est une ligne, chaque tâche une station. Tapez où vous voulez aller, déposez un
            fichier, l&apos;IA fait le trajet.
          </p>
          <div className="row wrap" style={{ marginTop: 22, gap: 8 }}>
            {LINES.map((l) => (
              <span key={l.key} className="row gap-6" style={{ ...lineStyle(l.key), fontSize: 12.5, color: "#e6e2d8" }}>
                <span className="pastille sm">{l.code}</span>
                {l.name}
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="onb-right">
        {mode === "choice" ? (
          <>
            <div>
              <div className="eyebrow">
                <span className="bar" style={{ background: "var(--ink)" }} /> Premier départ
              </div>
              <h2 className="title-lg">Par où voulez-vous commencer ?</h2>
            </div>
            <button className="onb-choice" onClick={demo} disabled={busy}>
              <span className="pastille lg" style={lineStyle("stock")}>
                <Icon name="play" size={20} />
              </span>
              <span className="grow">
                <div className="title-md">Explorer une entreprise de démonstration</div>
                <div className="muted mt-8">La Brûlerie des Quais, torréfacteur lyonnais : 12 mois d&apos;activité, factures, stock, atelier, équipe…</div>
              </span>
              {busy ? <span className="train" style={{ width: 60 }} /> : <Icon name="arrow-right" size={20} />}
            </button>
            <button className="onb-choice" onClick={() => setMode("own")}>
              <span className="pastille lg" style={lineStyle("ventes")}>
                <Icon name="building" size={20} />
              </span>
              <span className="grow">
                <div className="title-md">Démarrer avec mon entreprise</div>
                <div className="muted mt-8">Un réseau vierge. Importez ensuite vos clients, articles ou factures en déposant simplement vos fichiers.</div>
              </span>
              <Icon name="arrow-right" size={20} />
            </button>
            <label className="btn btn-ghost" style={{ alignSelf: "flex-start" }}>
              <Icon name="upload" size={14} /> Restaurer une sauvegarde
              <input type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && void restore(e.target.files[0])} />
            </label>
            <p className="small muted" style={{ maxWidth: 520 }}>
              Vos données restent dans ce navigateur, sur cet appareil. Pensez à exporter régulièrement une sauvegarde depuis les Réglages.
            </p>
          </>
        ) : (
          <form
            className="col gap-16"
            onSubmit={(e) => {
              e.preventDefault();
              if (!company.name.trim()) return;
              startEmpty(company, { name: user.trim() || "Vous" });
            }}
          >
            <div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMode("choice")} style={{ marginBottom: 10 }}>
                <Icon name="chevron-left" size={14} /> Retour
              </button>
              <h2 className="title-lg">Présentez votre entreprise</h2>
              <p className="muted mt-8">Quatre informations suffisent. Tout le reste se complète plus tard dans les Réglages.</p>
            </div>
            <div className="form-grid">
              <div className="field span-6">
                <label className="field-label">
                  Nom de l&apos;entreprise <span className="req">*</span>
                </label>
                <input className="input" autoFocus value={company.name} onChange={(e) => setCompany({ ...company, name: e.target.value })} placeholder="Ex. Atelier Dupont" />
              </div>
              <div className="field span-3">
                <label className="field-label">Activité</label>
                <input className="input" value={company.activity} onChange={(e) => setCompany({ ...company, activity: e.target.value })} placeholder="Ex. Menuiserie" />
              </div>
              <div className="field span-3">
                <label className="field-label">Ville</label>
                <input className="input" value={company.city} onChange={(e) => setCompany({ ...company, city: e.target.value })} />
              </div>
              <div className="field span-3">
                <label className="field-label">SIREN</label>
                <input className="input" value={company.siren} onChange={(e) => setCompany({ ...company, siren: e.target.value })} placeholder="9 chiffres" />
              </div>
              <div className="field span-3">
                <label className="field-label">Votre prénom</label>
                <input className="input" value={user} onChange={(e) => setUser(e.target.value)} />
              </div>
            </div>
            <button className="btn btn-primary btn-lg" type="submit" disabled={!company.name.trim()} style={{ alignSelf: "flex-start" }}>
              Ouvrir mon réseau <Icon name="arrow-right" size={16} />
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
