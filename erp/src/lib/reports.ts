"use client";
// Rapports de l'onglet Visuels et blocs du tableau de bord (enregistrés dans la base locale).
import type { DashWidget, VisualReport, VisualSpec } from "./types";
import { useDB } from "./store";
import { uid } from "./format";

export const WIDGETS: { type: string; label: string; icon: string; size: DashWidget["size"]; description: string }[] = [
  { type: "kpis", label: "Chiffres clés", icon: "gauge", size: 12, description: "CA du mois, à encaisser, trésorerie, stock" },
  { type: "avalider", label: "À valider", icon: "check-check", size: 6, description: "Ce que Nova a préparé pour vous" },
  { type: "ca", label: "Ventes et dépenses", icon: "bar-chart-3", size: 6, description: "12 derniers mois" },
  { type: "treso", label: "Trésorerie", icon: "landmark", size: 6, description: "Évolution du solde" },
  { type: "agenda", label: "À venir", icon: "calendar", size: 6, description: "Échéances, livraisons, rendez-vous" },
  { type: "activite", label: "Activité récente", icon: "history", size: 6, description: "Dernières modifications" },
  { type: "topclients", label: "Meilleurs clients", icon: "users", size: 4, description: "Sur 12 mois" },
  { type: "pipeline", label: "Pipeline commercial", icon: "target", size: 4, description: "Opportunités par étape" },
  { type: "stock", label: "Stock à surveiller", icon: "package", size: 4, description: "Articles sous le seuil" },
  { type: "raccourcis", label: "Raccourcis", icon: "zap", size: 12, description: "Vos créations les plus fréquentes" },
];

export const DEFAULT_DASHBOARD: DashWidget[] = [
  { id: "w-kpis", type: "kpis", size: 12 },
  { id: "w-avalider", type: "avalider", size: 6 },
  { id: "w-ca", type: "ca", size: 6 },
  { id: "w-agenda", type: "agenda", size: 4 },
  { id: "w-topclients", type: "topclients", size: 4 },
  { id: "w-pipeline", type: "pipeline", size: 4 },
  { id: "w-treso", type: "treso", size: 6 },
  { id: "w-activite", type: "activite", size: 6 },
];

export function dashboard(): DashWidget[] {
  return useDB.getState().prefs.dashboard || DEFAULT_DASHBOARD;
}

export function setDashboard(next: DashWidget[]) {
  useDB.getState().setPrefs({ dashboard: next });
}

export function pinVisual(report: string, visual: string) {
  const cur = dashboard();
  if (cur.some((w) => w.ref?.report === report && w.ref.visual === visual)) return false;
  setDashboard([...cur, { id: uid(), type: "visual", size: 6, ref: { report, visual } }]);
  return true;
}

export function findVisual(report: string, visual: string): VisualSpec | undefined {
  const r = useDB.getState().reports.find((x) => x.id === report);
  return r?.pages.flatMap((p) => p.visuals).find((v) => v.id === visual);
}

export function saveReport(r: VisualReport) {
  const s = useDB.getState();
  const next = { ...r, updatedAt: new Date().toISOString() };
  useDB.setState({ reports: s.reports.some((x) => x.id === r.id) ? s.reports.map((x) => (x.id === r.id ? next : x)) : [...s.reports, next] });
}

export function deleteReport(id: string) {
  const s = useDB.getState();
  useDB.setState({ reports: s.reports.filter((x) => x.id !== id) });
  const dash = s.prefs.dashboard;
  if (dash) s.setPrefs({ dashboard: dash.filter((w) => w.ref?.report !== id) });
}

export function newReport(name: string, visuals: VisualSpec[] = []): VisualReport {
  const now = new Date().toISOString();
  return { id: uid(), name, createdAt: now, updatedAt: now, pages: [{ id: uid(), name: "Page 1", visuals }] };
}
