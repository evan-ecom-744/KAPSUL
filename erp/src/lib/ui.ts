"use client";
// État d'interface (non persisté) : palette, assistant, toasts, modales, dépôt de fichiers.
import { create } from "zustand";
import { useMemo } from "react";
import { useRouter } from "next/navigation";
import type { ActionCtx, PromptOptions, Rec, Tone } from "./types";
import { db } from "./store";
import { uid } from "./format";

export interface Toast {
  id: string;
  message: string;
  tone: Tone;
}

export type Modal =
  | { kind: "prompt"; opts: PromptOptions; resolve: (v: Record<string, unknown> | null) => void }
  | { kind: "confirm"; message: string; resolve: (v: boolean) => void }
  | { kind: "relance"; record: Rec }
  | null;

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  actions?: AiAction[];
  pending?: boolean;
}

export interface AiAction {
  label: string;
  type: "navigate" | "create";
  path?: string;
  collection?: string;
  fields?: { key: string; value: string }[];
  lines?: { label: string; qty: number; price: number; vat: number; article?: string }[];
}

interface UIState {
  cmdOpen: boolean;
  cmdSeed: string;
  assistantOpen: boolean;
  railOpen: boolean;
  chat: ChatMessage[];
  /** Question à envoyer dès l'ouverture de l'assistant. */
  askQueue: string | null;
  toasts: Toast[];
  modal: Modal;
  /** Fichiers lâchés n'importe où, à traiter par la page Dépôt. */
  droppedFiles: File[];
  aiEnabled: boolean | null;
  openCmd: (seed?: string) => void;
  closeCmd: () => void;
  openAssistant: (question?: string) => void;
  closeAssistant: () => void;
  setRail: (open: boolean) => void;
  setChat: (fn: (prev: ChatMessage[]) => ChatMessage[]) => void;
  consumeAsk: () => string | null;
  toast: (message: string, tone?: Tone) => void;
  dismissToast: (id: string) => void;
  setModal: (m: Modal) => void;
  setDropped: (files: File[]) => void;
  setAiEnabled: (v: boolean) => void;
}

export const useUI = create<UIState>()((set, get) => ({
  cmdOpen: false,
  cmdSeed: "",
  assistantOpen: false,
  railOpen: false,
  chat: [],
  askQueue: null,
  toasts: [],
  modal: null,
  droppedFiles: [],
  aiEnabled: null,
  openCmd: (seed = "") => set({ cmdOpen: true, cmdSeed: seed }),
  closeCmd: () => set({ cmdOpen: false, cmdSeed: "" }),
  openAssistant: (question) => set({ assistantOpen: true, cmdOpen: false, askQueue: question ?? null }),
  closeAssistant: () => set({ assistantOpen: false }),
  setRail: (open) => set({ railOpen: open }),
  setChat: (fn) => set((s) => ({ chat: fn(s.chat) })),
  consumeAsk: () => {
    const q = get().askQueue;
    if (q) set({ askQueue: null });
    return q;
  },
  toast: (message, tone = "info") => {
    const id = uid();
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, message, tone }] }));
    setTimeout(() => get().dismissToast(id), tone === "danger" ? 6000 : 3800);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  setModal: (m) => set({ modal: m }),
  setDropped: (files) => set({ droppedFiles: files }),
  setAiEnabled: (v) => set({ aiEnabled: v }),
}));

export const toast = (message: string, tone?: Tone) => useUI.getState().toast(message, tone);

/** Contexte passé aux actions métier (boutons des fiches). */
export function useActionCtx(): ActionCtx {
  const router = useRouter();
  return useMemo<ActionCtx>(
    () => ({
      db: { create: db.create, update: db.update, remove: db.remove, get: db.get, list: db.list },
      navigate: (p) => router.push(p),
      toast: (m, t) => useUI.getState().toast(m, t),
      prompt: (opts) => new Promise((resolve) => useUI.getState().setModal({ kind: "prompt", opts, resolve })),
      confirm: (message) => new Promise((resolve) => useUI.getState().setModal({ kind: "confirm", message, resolve })),
      openModal: (kind, payload) => {
        if (kind === "relance") useUI.getState().setModal({ kind: "relance", record: payload as Rec });
      },
    }),
    [router],
  );
}
