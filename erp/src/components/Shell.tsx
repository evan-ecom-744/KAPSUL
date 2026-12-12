"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { storeEvents, useDB } from "@/lib/store";
import { useUI } from "@/lib/ui";
import { fetchAiStatus } from "@/lib/ai-client";
import { accessFor, hasAnyPin, lockNow, moduleOfPath, MODULE_LABELS, useCurrentUser } from "@/lib/security";
import { backgroundMenu } from "@/lib/menus";
import Sidebar from "./Sidebar";
import Topbar from "./Topbar";
import CommandPalette from "./CommandPalette";
import Blob from "./Blob";
import Toasts from "./Toasts";
import Modals from "./Modals";
import Onboarding from "./Onboarding";
import ContextMenu from "./ContextMenu";
import Peek from "./Peek";
import LockScreen from "./LockScreen";
import { Empty } from "./bits";
import Icon from "./Icon";

export default function Shell({ children }: { children: React.ReactNode }) {
  const hydrated = useDB((s) => s.hydrated);
  const onboarded = useDB((s) => s.onboarded);
  const locked = useDB((s) => s.locked);
  const theme = useDB((s) => s.prefs.theme);
  const density = useDB((s) => s.prefs.density);
  const lockEnabled = useDB((s) => s.security.lockEnabled);
  const autoLock = useDB((s) => s.security.autoLockMinutes);
  const pathname = usePathname();
  const router = useRouter();
  const railOpen = useUI((s) => s.railOpen);
  const cmdOpen = useUI((s) => s.cmdOpen);
  const studio = useUI((s) => s.studio);
  const user = useCurrentUser();
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  // Thème et densité appliqués à toute la page
  useEffect(() => {
    document.documentElement.dataset.theme = theme || "horizon";
    document.documentElement.dataset.density = density || "confort";
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", getComputedStyle(document.documentElement).getPropertyValue("--ac").trim() || "#7c3aed");
  }, [theme, density]);

  // Si IndexedDB ne répond pas, on n'attend pas indéfiniment.
  useEffect(() => {
    const t = setTimeout(() => {
      if (!useDB.getState().hydrated) useDB.setState({ hydrated: true });
    }, 2500);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    void fetchAiStatus().then((v) => useUI.getState().setAiEnabled(v));
  }, []);

  // Refus de la base (document fiscal verrouillé, suppression interdite…) → message clair
  useEffect(() => {
    const on = (e: Event) => useUI.getState().toast((e as CustomEvent<{ message: string }>).detail.message, "warning");
    storeEvents.addEventListener("blocked", on);
    return () => storeEvents.removeEventListener("blocked", on);
  }, []);

  // Mise en veille automatique après inactivité
  useEffect(() => {
    if (!lockEnabled || !autoLock) return;
    let last = Date.now();
    const bump = () => (last = Date.now());
    const evs = ["pointerdown", "keydown", "wheel", "pointermove"];
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const t = setInterval(() => {
      if (!useDB.getState().locked && hasAnyPin() && Date.now() - last > autoLock * 60_000) lockNow();
    }, 15_000);
    return () => {
      clearInterval(t);
      evs.forEach((e) => window.removeEventListener(e, bump));
    };
  }, [lockEnabled, autoLock]);

  // Raccourcis clavier globaux
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      const s = useUI.getState();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (s.cmdOpen) s.closeCmd();
        else s.openCmd();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        const blob = useDB.getState().prefs.blob;
        if (blob.hidden) useDB.getState().setPrefs({ blob: { ...blob, hidden: false } });
        if (s.assistantOpen) s.closeAssistant();
        else s.openAssistant();
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        lockNow();
      } else if (e.key === "/" && !typing) {
        e.preventDefault();
        s.openCmd();
      } else if (e.key === "Escape") {
        if (s.menu) s.closeMenu();
        else if (s.cmdOpen) s.closeCmd();
        else if (s.modal) return;
        else if (s.peek) s.setPeek(null);
        else if (s.assistantOpen) s.closeAssistant();
        else if (s.studio) s.setStudio(false);
        else if (s.railOpen) s.setRail(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Clic droit sur le fond : raccourcis généraux (le menu natif reste disponible avec Maj, et dans les champs)
  useEffect(() => {
    const onCtx = (e: MouseEvent) => {
      if (e.defaultPrevented || e.shiftKey) return;
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable=true], a[href^='http'], .allow-native")) return;
      if (!t.closest(".app")) return;
      e.preventDefault();
      useUI.getState().openMenu(e.clientX, e.clientY, backgroundMenu((p) => router.push(p)), "Raccourcis");
    };
    window.addEventListener("contextmenu", onCtx);
    return () => window.removeEventListener("contextmenu", onCtx);
  }, [router]);

  // Dépôt de fichiers n'importe où dans l'application
  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current++;
      setDragging(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (!depth.current) setDragging(false);
    };
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current = 0;
      setDragging(false);
      const files = Array.from(e.dataTransfer?.files || []);
      if (!files.length || !useDB.getState().onboarded || useDB.getState().locked) return;
      useUI.getState().setDropped(files);
      if (window.location.pathname !== "/depot") router.push("/depot");
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [router]);

  // Ferme les panneaux à chaque navigation
  useEffect(() => {
    const s = useUI.getState();
    s.setRail(false);
    s.closeMenu();
    s.setPeek(null);
  }, [pathname]);

  if (!mounted || !hydrated) {
    return (
      <div className="splash">
        <div className="col" style={{ alignItems: "center", gap: 18, width: 220 }}>
          <span className="logo big">N</span>
          <div className="loader-bar" style={{ width: "100%" }} />
          <span className="muted small">Chargement de Nova…</span>
        </div>
      </div>
    );
  }

  if (!onboarded) return <Onboarding />;
  if (locked) return <LockScreen />;

  if (pathname.startsWith("/imprimer")) {
    return (
      <>
        {children}
        <Toasts />
      </>
    );
  }

  const mod = moduleOfPath(pathname);
  const denied = accessFor(user.role, mod) === "none";

  return (
    <div className={`app ${studio ? "studio-on" : ""}`}>
      <Sidebar />
      {railOpen && <div className="overlay" style={{ zIndex: 84 }} onClick={() => useUI.getState().setRail(false)} />}
      <div className="main">
        <Topbar />
        {studio && (
          <div className="studio-bar">
            <Icon name="move" size={15} />
            <span className="grow">
              <b>Mode Studio</b> — glissez les blocs pour les déplacer, redimensionnez-les, masquez ou ajoutez des éléments. Sur une fiche, réorganisez les champs.
            </span>
            <button className="btn btn-sm" onClick={() => useUI.getState().setStudio(false)}>
              <Icon name="check" size={14} /> Terminer
            </button>
          </div>
        )}
        <main className="page" key={pathname}>
          {denied ? (
            <Empty
              title="Accès réservé"
              text={`Votre rôle ne donne pas accès au module « ${MODULE_LABELS[mod]} ». Demandez à un administrateur de modifier vos droits (Paramètres › Utilisateurs).`}
              action={
                <button className="btn btn-primary" onClick={() => router.push("/")}>
                  <Icon name="home" size={15} /> Retour à l&apos;accueil
                </button>
              }
            />
          ) : (
            children
          )}
        </main>
      </div>
      {cmdOpen && <CommandPalette />}
      <Blob />
      <Peek />
      <ContextMenu />
      {dragging && (
        <div className="drop-overlay">
          <div className="inner">
            <div className="drop-orb" />
            <div className="title-lg" style={{ color: "#fff" }}>
              Lâchez, l&apos;IA s&apos;occupe du reste
            </div>
            <p style={{ marginTop: 10, color: "rgba(255,255,255,.85)" }}>
              <Icon name="sparkles" size={14} /> Factures, bons de commande, devis, listes clients, tableaux Excel, CV…
            </p>
          </div>
        </div>
      )}
      <Modals />
      <Toasts />
    </div>
  );
}
