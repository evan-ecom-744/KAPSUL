// Lecture de fichiers par l'IA, réponse JSON streamée (évite les délais d'attente).
import type Anthropic from "@anthropic-ai/sdk";
import { guard, AI_MODEL, EXTRACT_FORMAT, TABLE_FORMAT, ai, aiConfigured, extractSystem, friendlyError, jsonError, tableSystem } from "@/lib/ai-server";

export const dynamic = "force-dynamic";

interface Body {
  mode?: "document" | "table";
  fileName?: string;
  mediaType?: string;
  data?: string;
  text?: string;
  context?: string;
  today?: string;
  company?: string;
}

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
type ImageType = (typeof IMAGE_TYPES)[number];

export async function POST(req: Request) {
  if (!aiConfigured()) return jsonError("L'IA n'est pas configurée sur ce site.", 503);
  const blocked = guard(req, { perMinute: 20, maxBytes: 12000000 });
  if (blocked) return blocked;
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return jsonError("Requête illisible (fichier trop volumineux ?).", 413);
  }
  const today = /^\d{4}-\d{2}-\d{2}$/.test(body.today || "") ? body.today! : new Date().toISOString().slice(0, 10);
  const fileName = String(body.fileName || "fichier").slice(0, 200);

  let params: Anthropic.MessageCreateParamsNonStreaming;
  if (body.mode === "table") {
    if (!body.text) return jsonError("Tableau vide.");
    params = {
      model: AI_MODEL,
      max_tokens: 6000,
      system: tableSystem(),
      messages: [{ role: "user", content: `Fichier : ${fileName}\n\n${body.text.slice(0, 20000)}` }],
      output_config: { effort: "low", format: TABLE_FORMAT },
    };
  } else {
    const content: Anthropic.ContentBlockParam[] = [];
    if (body.data && body.mediaType === "application/pdf") {
      content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: body.data }, title: fileName });
    } else if (body.data && IMAGE_TYPES.includes(body.mediaType as ImageType)) {
      content.push({ type: "image", source: { type: "base64", media_type: body.mediaType as ImageType, data: body.data } });
    } else if (body.text) {
      content.push({ type: "document", source: { type: "text", media_type: "text/plain", data: body.text.slice(0, 150000) }, title: fileName });
    } else {
      return jsonError("Aucun contenu lisible.");
    }
    content.push({
      type: "text",
      text: `Fichier : « ${fileName} ».\n\nANNUAIRE ACTUEL DE L'ERP (pour reprendre les noms exacts) :\n${String(body.context || "(vide)").slice(0, 40000)}\n\nLis ce fichier et propose les fiches à créer.`,
    });
    params = {
      model: AI_MODEL,
      max_tokens: 24000,
      system: extractSystem(String(body.company || ""), today),
      messages: [{ role: "user", content }],
      output_config: { effort: "medium", format: EXTRACT_FORMAT },
    };
  }

  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let started = false;
      let closed = false;
      const write = (s: string) => {
        if (!closed) controller.enqueue(enc.encode(s));
      };
      // Espaces de maintien tant que le modèle réfléchit (avant le premier caractère JSON).
      const keepAlive = setInterval(() => {
        if (!started) write(" ");
      }, 4000);
      try {
        const s = ai().messages.stream(params);
        s.on("text", (delta) => {
          started = true;
          write(delta);
        });
        const final = await s.finalMessage();
        if (final.stop_reason === "refusal") write("\n[[ERREUR]] L'IA a refusé de traiter ce fichier.");
        else if (final.stop_reason === "max_tokens") write("\n[[ERREUR]] Document trop long : la lecture a été interrompue. Essayez de le découper.");
      } catch (e) {
        console.error("extract", e);
        write(`\n[[ERREUR]] ${friendlyError(e)}`);
      } finally {
        clearInterval(keepAlive);
        closed = true;
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" } });
}
