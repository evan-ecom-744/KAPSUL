"use client";
// Fichiers déposés : conservés dans IndexedDB (jamais envoyés ailleurs, sauf lecture IA ponctuelle).
import { del as idbDel, get as idbGet, set as idbSet } from "idb-keyval";
import { fileToBase64 } from "./ai-client";

const key = (id: string) => `file:${id}`;

export async function saveFile(id: string, blob: Blob): Promise<void> {
  try {
    await idbSet(key(id), blob);
  } catch {
    /* quota dépassé : le document reste référencé sans son fichier */
  }
}
export async function loadFile(id: string): Promise<Blob | undefined> {
  try {
    return (await idbGet(key(id))) as Blob | undefined;
  } catch {
    return undefined;
  }
}
export async function deleteFile(id: string): Promise<void> {
  try {
    await idbDel(key(id));
  } catch {
    /* rien */
  }
}

export function fileSize(n: unknown): string {
  const b = Number(n) || 0;
  if (b < 1024) return `${b} o`;
  if (b < 1024 * 1024) return `${Math.round(b / 102.4) / 10} Ko`;
  return `${Math.round(b / (1024 * 102.4)) / 10} Mo`;
}

export const AI_MAX_BYTES = 3.5 * 1024 * 1024;

/** Réduit une photo trop lourde (max 1800 px, JPEG) avant lecture par l'IA. */
export async function imageForAi(file: File): Promise<{ mediaType: string; data: string }> {
  const small = file.size < 1.2 * 1024 * 1024 && /^image\/(png|jpeg|webp|gif)$/.test(file.type);
  if (small) return { mediaType: file.type, data: await fileToBase64(file) };
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image illisible");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob: Blob = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Conversion impossible"))), "image/jpeg", 0.85));
  return { mediaType: "image/jpeg", data: await fileToBase64(blob) };
}

/** Type de pièce selon le nom ou le format. */
export function fileKind(f: File): "pdf" | "image" | "table" | "text" | "other" {
  const n = f.name.toLowerCase();
  if (n.endsWith(".pdf") || f.type === "application/pdf") return "pdf";
  if (/\.(png|jpe?g|webp|gif|heic)$/.test(n) || f.type.startsWith("image/")) return "image";
  if (/\.(csv|tsv|xlsx|xlsm)$/.test(n)) return "table";
  if (/\.(txt|md|eml)$/.test(n) || f.type.startsWith("text/")) return "text";
  return "other";
}
