"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useDB } from "@/lib/store";
import { useUI } from "@/lib/ui";
import { fetchAiStatus } from "@/lib/ai-client";
import Rail from "./Rail";
import Topbar from "./Topbar";
import CommandPalette from "./CommandPalette";
import Assistant from "./Assistant";
import Toasts from "./Toasts";
import Modals from "./Modals";
import Onboarding from "./Onboarding";
import Icon from "./Icon";

export default function Shell({ children }: { children: React.ReactNode }) {
  const hydrated = useDB((s) => s.hydrated);
  const onboarded = useDB((s) => s.onboarded);
  const pathname = usePathname();
  const router = useRouter();
  const railOpen = useUI((s) => s.railOpen);
  const cmdOpen = useUI((s) => s.cmdOpen);
  const assistantOpen = useUI((s) => s.assistantOpen);
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  // Sécurité : si IndexedDB ne répond pas, on n'attend pas indéfiniment.
  useEffect(() => {
    const t = setTimeout(() => {
      if (!useDB.getState().hydrated) useDB.setState({ hydrated: true });
    }, 2500);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    void fetchAiStatus().then((v) => useUI.getState().setAiEnabled(v));
  }, []);

  // Raccourcis clavier globaux
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        const s = useUI.getState();
        if (s.cmdOpen) s.closeCmd();
        else s.openCmd();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        const s = useUI.getState();
        if (s.assistantOpen) s.closeAssistant();
        else s.openAssistant();
      } else if (e.key === "/" && !typing) {
        e.preventDefault();
        useUI.getState().openCmd();
      } else if (e.key === "Escape") {
        const s = useUI.getState();
        if (s.cmdOpen) s.closeCmd();
        else if (s.modal) return;
        else if (s.assistantOpen) s.closeAssistant();
        else if (s.railOpen) s.setRail(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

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
      if (!files.length || !useDB.getState().onboarded) return;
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

  // Ferme le menu mobile à chaque navigation
  useEffect(() => {
    useUI.getState().setRail(false);
  }, [pathname]);

  if (!mounted || !hydrated) {
    return (
      <div className="splash">
        <div className="col" style={{ alignItems: "center", gap: 18, width: 220 }}>
          <span className="brand-mark" style={{ width: 46, height: 46, borderRadius: 14 }} />
          <div className="train" style={{ width: "100%" }} />
          <span className="muted small">Chargement du réseau…</span>
        </div>
      </div>
    );
  }

  if (!onboarded) return <Onboarding />;

  if (pathname.startsWith("/imprimer")) {
    return (
      <>
        {children}
        <Toasts />
      </>
    );
  }

  return (
    <div className="app">
      <Rail />
      {railOpen && <div className="overlay" style={{ zIndex: 84 }} onClick={() => useUI.getState().setRail(false)} />}
      <div className="main">
        <Topbar />
        <main className="page" key={pathname}>
          {children}
        </main>
      </div>
      {cmdOpen && <CommandPalette />}
      {assistantOpen && <Assistant />}
      {dragging && (
        <div className="drop-overlay">
          <div className="inner">
            <div className="ai-orb" style={{ width: 64, height: 64, margin: "0 auto 18px" }} />
            <div className="title-lg" style={{ color: "#fff" }}>
              Lâchez, l&apos;IA s&apos;occupe du reste
            </div>
            <p style={{ marginTop: 10, color: "#d9d5cb" }}>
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
