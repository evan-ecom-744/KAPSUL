"use client";
// Écran de verrouillage : choix de l'utilisateur puis code PIN (4 à 8 chiffres).
import { useEffect, useRef, useState } from "react";
import { useDB } from "@/lib/store";
import { ROLES, unlockAs } from "@/lib/security";
import { initials } from "@/lib/format";
import Icon from "./Icon";

export default function LockScreen() {
  const all = useDB((s) => s.users);
  // Seuls les comptes protégés par un code peuvent rouvrir une session verrouillée.
  const users = all.filter((u) => u.active && !!u.pinHash);
  const currentId = useDB((s) => s.security.currentUserId);
  const company = useDB((s) => s.settings.company.name);
  const [who, setWho] = useState(currentId);
  const [pin, setPin] = useState("");
  const [err, setErr] = useState("");
  // Compteur d'essais conservé même si la page est rechargée.
  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem("nova-lock-tries") || "{}") as { tries?: number; waitUntil?: number };
    } catch {
      return {};
    }
  })();
  const [tries, setTries] = useState(saved.tries || 0);
  const [waitUntil, setWaitUntil] = useState(saved.waitUntil || 0);
  const [now, setNow] = useState(Date.now());
  const input = useRef<HTMLInputElement>(null);
  const u = users.find((x) => x.id === who) || users[0];

  useEffect(() => {
    input.current?.focus();
  }, [who]);
  useEffect(() => {
    if (waitUntil <= now) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [waitUntil, now]);
  const blocked = waitUntil > now;

  const submit = (code: string) => {
    if (!u || blocked) return;
    if (unlockAs(u.id, code)) {
      localStorage.removeItem("nova-lock-tries");
      return;
    }
    const n = tries + 1;
    setTries(n);
    setPin("");
    localStorage.setItem("nova-lock-tries", JSON.stringify({ tries: n, waitUntil: n >= 3 ? Date.now() + Math.min(300, 15 * 2 ** (n - 3)) * 1000 : 0 }));
    // Ralentit les essais en série (protection contre la force brute).
    if (n >= 3) {
      const wait = Math.min(300, 15 * 2 ** (n - 3));
      setWaitUntil(Date.now() + wait * 1000);
      setNow(Date.now());
      setErr(`Code incorrect. Patientez ${wait} s avant un nouvel essai.`);
    } else setErr("Code incorrect.");
  };

  return (
    <div className="lock">
      <div className="lock-sun" aria-hidden="true" />
      <div className="lock-card">
        <span className="logo big">N</span>
        <div className="muted small">{company || "Nova"}</div>
        <h1>Session verrouillée</h1>
        <div className="lock-users">
          {users.map((x) => (
            <button key={x.id} className={`lock-user ${x.id === u?.id ? "on" : ""}`} onClick={() => (setWho(x.id), setPin(""), setErr(""))}>
              <span className="avatar">{initials(x.name)}</span>
              <span className="small ellipsis">{x.name}</span>
            </button>
          ))}
        </div>
        {u && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit(pin);
            }}
            className="col"
            style={{ alignItems: "center", gap: 12, width: "100%" }}
          >
            <div className="muted small">
              {ROLES.find((r) => r.value === u.role)?.label} · {u.pinHash ? "saisissez votre code PIN" : "aucun code PIN"}
            </div>
            {u.pinHash ? (
              <>
                <div className="pin-dots" onClick={() => input.current?.focus()}>
                  {Array.from({ length: Math.max(4, pin.length) }).map((_, i) => (
                    <span key={i} className={i < pin.length ? "on" : ""} />
                  ))}
                </div>
                <input
                  ref={input}
                  className="pin-input"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={8}
                  value={pin}
                  disabled={blocked}
                  aria-label="Code PIN"
                  onChange={(e) => {
                    setErr("");
                    setPin(e.target.value.replace(/\D/g, "").slice(0, 8));
                  }}
                />
                <button className="btn btn-primary" type="submit" disabled={pin.length < 4 || blocked} style={{ minWidth: 180 }}>
                  <Icon name="unlock" size={15} /> {blocked ? `Patientez ${Math.ceil((waitUntil - now) / 1000)} s` : "Déverrouiller"}
                </button>
              </>
            ) : (
              <button className="btn btn-primary" type="submit" style={{ minWidth: 180 }}>
                <Icon name="login" size={15} /> Ouvrir la session
              </button>
            )}
            {err && <div className="lock-err">{err}</div>}
          </form>
        )}
        <p className="tiny faint" style={{ maxWidth: 300, textAlign: "center" }}>
          Code oublié ? Un administrateur peut le réinitialiser dans Paramètres › Utilisateurs.
        </p>
      </div>
    </div>
  );
}
