"use client";
// Appels au serveur IA (routes /api/ai/*) — jamais de clé côté navigateur.
import type { AiAction } from "./ui";

export async function fetchAiStatus(): Promise<boolean> {
  try {
    const r = await fetch("/api/ai/status", { cache: "no-store" });
    if (!r.ok) return false;
    const j = (await r.json()) as { enabled?: boolean };
    return !!j.enabled;
  } catch {
    return false;
  }
}

export interface AssistReply {
  reply: string;
  actions: AiAction[];
}

export async function askAssistant(body: { messages: { role: "user" | "assistant"; content: string }[]; context: string; path: string; form?: string }): Promise<AssistReply> {
  const r = await fetch("/api/ai/assist", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => ({}))) as Partial<AssistReply> & { error?: string };
  if (!r.ok) throw new Error(j.error || `Erreur ${r.status}`);
  return { reply: j.reply || "", actions: j.actions || [] };
}

/** Lit un flux texte (route streamée) et renvoie le texte complet. */
export async function streamText(url: string, body: unknown, onProgress?: (chars: number) => void, signal?: AbortSignal): Promise<string> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal });
  if (!r.ok || !r.body) {
    const j = (await r.json().catch(() => ({}))) as { error?: string };
    throw new Error(j.error || `Erreur ${r.status}`);
  }
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let out = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out += dec.decode(value, { stream: true });
    onProgress?.(out.length);
  }
  out += dec.decode();
  return out;
}

// ——— Pré-remplissage d'un formulaire (depuis l'IA) ———
const PREFILL_KEY = "erp-prefill";
export interface Prefill {
  collection: string;
  fields: { key: string; value: string }[];
  lines?: { label?: string; qty?: number; price?: number; vat?: number; article?: string }[];
}
export function setPrefill(p: Prefill) {
  try {
    sessionStorage.setItem(PREFILL_KEY, JSON.stringify(p));
  } catch {
    /* stockage indisponible */
  }
}
export function takePrefill(collection: string): Prefill | null {
  try {
    const raw = sessionStorage.getItem(PREFILL_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Prefill;
    if (p.collection !== collection) return null;
    sessionStorage.removeItem(PREFILL_KEY);
    return p;
  } catch {
    return null;
  }
}

/** Fichier → base64 (sans l'en-tête data:). */
export function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(",")[1] || "");
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(file);
  });
}
