// Thèmes de couleurs proposés dans Paramètres › Apparence (variables CSS dans horizon.css).
import type { ThemeKey } from "./types";

export const THEMES: { key: ThemeKey; label: string; description: string; colors: [string, string, string]; dark?: boolean; meta: string }[] = [
  { key: "horizon", label: "Horizon", description: "Violet, rose et orangé : le thème signature.", colors: ["#7c3aed", "#db2777", "#f97316"], meta: "#7c3aed" },
  { key: "aurore", label: "Aurore", description: "Rose poudré et pêche, tout en douceur.", colors: ["#db2777", "#f472b6", "#fb923c"], meta: "#db2777" },
  { key: "ocean", label: "Océan", description: "Bleus profonds et turquoise, très calme.", colors: ["#2563eb", "#0891b2", "#22d3ee"], meta: "#2563eb" },
  { key: "emeraude", label: "Émeraude", description: "Verts frais, idéal pour un bureau lumineux.", colors: ["#059669", "#10b981", "#84cc16"], meta: "#059669" },
  { key: "corail", label: "Corail", description: "Orange vitaminé et rouge corail.", colors: ["#ea580c", "#f43f5e", "#f59e0b"], meta: "#ea580c" },
  { key: "graphite", label: "Graphite", description: "Sobre et contrasté, pour les puristes.", colors: ["#334155", "#475569", "#7c3aed"], meta: "#334155" },
  { key: "nuit", label: "Nuit", description: "Mode sombre, reposant en fin de journée.", colors: ["#8b5cf6", "#ec4899", "#f97316"], dark: true, meta: "#120f1f" },
];
