// Sécurité : rôles, droits par module, codes PIN, vérification des chaînes d'audit et de scellement.
// Important : l'application fonctionne en local (navigateur). Ces contrôles protègent contre les
// erreurs et les accès non autorisés sur un poste partagé ; un hébergement multi-utilisateurs
// devra les doubler côté serveur.
import type { Access, AppUser, AuditEntry, FiscalSeal, Role, SecuritySettings } from "./types";
import { sha256 } from "./sha256";
import { useDB } from "./store";
import { auditHash, MATRIX, sealHash, type ModuleKey } from "./chain";
import { STATION_MAP, stationForPath } from "./lines";
import { getCollection } from "./schema";

export type { ModuleKey } from "./chain";
export { MATRIX } from "./chain";

export const ROLES: { value: Role; label: string; description: string }[] = [
  { value: "admin", label: "Administrateur", description: "Accès complet, gère les utilisateurs, la sécurité et les paramètres." },
  { value: "comptable", label: "Comptable", description: "Finance et achats en écriture, consultation des ventes et du stock." },
  { value: "commercial", label: "Commercial", description: "Ventes, clients et projets ; pas d'accès à la paie ni à la comptabilité." },
  { value: "logistique", label: "Logistique", description: "Stock, achats et production ; consultation des ventes." },
  { value: "rh", label: "Ressources humaines", description: "Salariés, congés, recrutement uniquement." },
  { value: "lecture", label: "Lecture seule", description: "Peut tout consulter (hors RH), ne modifie rien." },
];

export const MODULE_LABELS: Record<ModuleKey, string> = {
  ventes: "Ventes",
  achats: "Achats",
  stock: "Stock",
  fabrication: "Production",
  finance: "Finance",
  equipe: "Ressources humaines",
  projets: "Projets & service",
  bureau: "Pilotage & documents",
  admin: "Paramètres & sécurité",
};

export function hashPin(pin: string, userId: string): string {
  return sha256(`nova-pin:${userId}:${pin}`);
}

export function currentUser(): AppUser {
  const s = useDB.getState();
  return s.users.find((u) => u.id === s.security.currentUserId) || s.users[0] || { id: "u0", name: s.settings.user.name, role: "admin", active: true };
}

export function useCurrentUser(): AppUser {
  const users = useDB((s) => s.users);
  const id = useDB((s) => s.security.currentUserId);
  const fallbackName = useDB((s) => s.settings.user.name);
  return users.find((u) => u.id === id) || users[0] || { id: "u0", name: fallbackName, role: "admin", active: true };
}

export function accessFor(role: Role, module: ModuleKey): Access {
  return MATRIX[role]?.[module] ?? "none";
}

/** Module d'une collection ou d'une page. */
export function moduleOfCollection(coll: string): ModuleKey {
  if (coll === "parametres" || coll === "conformite") return "admin";
  const def = getCollection(coll);
  if (def) return def.line;
  const st = STATION_MAP[coll];
  return st ? st.line : "bureau";
}

export function moduleOfPath(pathname: string): ModuleKey {
  const seg = pathname.split("/").filter(Boolean)[0] || "";
  if (!seg) return "bureau";
  if (seg === "parametres" || seg === "conformite") return "admin";
  if (seg === "imprimer") return moduleOfCollection(pathname.split("/").filter(Boolean)[1] || "");
  const st = stationForPath(pathname, null);
  if (st) return st.line;
  return moduleOfCollection(seg);
}

export function useAccess(module: ModuleKey): Access {
  const u = useCurrentUser();
  return accessFor(u.role, module);
}

export function canWrite(module: ModuleKey): boolean {
  return accessFor(currentUser().role, module) === "write";
}

// ——— Vérifications d'intégrité ———
export interface ChainCheck {
  ok: boolean;
  count: number;
  brokenAt?: number;
  detail?: string;
}

/** Le journal est stocké du plus récent au plus ancien. */
export function verifyAudit(entries: AuditEntry[]): ChainCheck {
  const chrono = [...entries].reverse();
  for (let i = 0; i < chrono.length; i++) {
    const e = chrono[i];
    const expectedPrev = i === 0 ? e.prev : chrono[i - 1].hash;
    if (e.prev !== expectedPrev) return { ok: false, count: chrono.length, brokenAt: i, detail: `Maillon manquant avant « ${e.label} »` };
    const { hash, ...rest } = e;
    if (auditHash(rest) !== hash) return { ok: false, count: chrono.length, brokenAt: i, detail: `Entrée modifiée : « ${e.label} »` };
  }
  return { ok: true, count: chrono.length };
}

/** Vérifie la chaîne de scellement ET la concordance avec les documents actuels. */
export function verifySeals(seals: FiscalSeal[]): ChainCheck {
  const s = useDB.getState();
  for (let i = 0; i < seals.length; i++) {
    const x = seals[i];
    const prev = i === 0 ? "GENESIS" : seals[i - 1].hash;
    if (x.prev !== prev) return { ok: false, count: seals.length, brokenAt: i, detail: `Rupture de chaîne avant ${x.number}` };
    const { hash, id: _id, ...rest } = x;
    void _id;
    if (sealHash(rest) !== hash) return { ok: false, count: seals.length, brokenAt: i, detail: `Scellement altéré : ${x.number}` };
    const rec = s.data[x.coll]?.[x.recId];
    if (!rec) return { ok: false, count: seals.length, brokenAt: i, detail: `${x.number} a disparu de la base` };
    const ttc = Math.round((Number(rec.totalTTC) || 0) * 100) / 100;
    if (rec.number !== x.number || String(rec.date) !== x.date || Math.abs(ttc - x.ttc) > 0.005) {
      return { ok: false, count: seals.length, brokenAt: i, detail: `${x.number} ne correspond plus à son scellement` };
    }
  }
  return { ok: true, count: seals.length };
}

// ——— Gestion des utilisateurs et du verrouillage ———
export function hasAnyPin(): boolean {
  return useDB.getState().users.some((u) => u.active && !!u.pinHash);
}

export function saveUser(u: AppUser) {
  const s = useDB.getState();
  const exists = s.users.some((x) => x.id === u.id);
  // Toujours au moins un administrateur actif.
  const next = exists ? s.users.map((x) => (x.id === u.id ? u : x)) : [...s.users, u];
  if (!next.some((x) => x.active && x.role === "admin")) throw new Error("Il faut garder au moins un administrateur actif.");
  useDB.setState({ users: next });
  s.audit_(exists ? "user.update" : "user.create", `${exists ? "Utilisateur modifié" : "Utilisateur ajouté"} : ${u.name} (${ROLES.find((r) => r.value === u.role)?.label})`);
}

export function removeUser(id: string) {
  const s = useDB.getState();
  const u = s.users.find((x) => x.id === id);
  if (!u) return;
  if (id === s.security.currentUserId) throw new Error("Vous ne pouvez pas supprimer votre propre compte.");
  const next = s.users.filter((x) => x.id !== id);
  if (!next.some((x) => x.active && x.role === "admin")) throw new Error("Il faut garder au moins un administrateur actif.");
  useDB.setState({ users: next });
  s.audit_("user.delete", `Utilisateur supprimé : ${u.name}`);
}

export function setPin(userId: string, pin: string | null) {
  const s = useDB.getState();
  useDB.setState({ users: s.users.map((u) => (u.id === userId ? { ...u, pinHash: pin ? hashPin(pin, userId) : undefined } : u)) });
  const u = s.users.find((x) => x.id === userId);
  s.audit_("user.pin", `${pin ? "Code PIN défini" : "Code PIN retiré"} pour ${u?.name ?? "?"}`);
}

export function updateSecurity(patch: Partial<SecuritySettings>) {
  const s = useDB.getState();
  useDB.setState({ security: { ...s.security, ...patch } });
  if (patch.lockEnabled !== undefined || patch.autoLockMinutes !== undefined)
    s.audit_("security", `Sécurité : verrouillage ${(patch.lockEnabled ?? s.security.lockEnabled) ? "activé" : "désactivé"}, mise en veille ${patch.autoLockMinutes ?? s.security.autoLockMinutes} min`);
}

/** Tente d'ouvrir la session d'un utilisateur. Renvoie false si le code est faux. */
export function unlockAs(userId: string, pin: string): boolean {
  const s = useDB.getState();
  const u = s.users.find((x) => x.id === userId && x.active);
  if (!u) return false;
  if (!u.pinHash && hasAnyPin()) return false;
  if (u.pinHash && hashPin(pin, userId) !== u.pinHash) {
    s.audit_("login.fail", `Code PIN erroné pour ${u.name}`);
    return false;
  }
  useDB.setState({ security: { ...s.security, currentUserId: userId }, locked: false });
  useDB.getState().audit_("login", `Ouverture de session : ${u.name}`);
  return true;
}

export function lockNow() {
  const s = useDB.getState();
  if (!hasAnyPin()) return false;
  s.audit_("lock", "Écran verrouillé");
  useDB.setState({ locked: true });
  return true;
}
