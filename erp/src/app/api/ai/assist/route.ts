// Bulle : réponse courte + actions (navigation, mise en évidence, formulaire pré-rempli ou rempli à l'écran).
import type Anthropic from "@anthropic-ai/sdk";
import { guard, AI_MODEL, ASSIST_FORMAT, ASSIST_SYSTEM, ai, aiConfigured, friendlyError, jsonError } from "@/lib/ai-server";

export const dynamic = "force-dynamic";

interface Body {
  messages?: { role: "user" | "assistant"; content: string }[];
  context?: string;
  path?: string;
  form?: string;
}

export async function POST(req: Request) {
  if (!aiConfigured()) return jsonError("L'IA n'est pas configurée sur ce site.", 503);
  const blocked = guard(req, { perMinute: 30, maxBytes: 300000 });
  if (blocked) return blocked;
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return jsonError("Requête illisible.");
  }
  const history = (body.messages || [])
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-12)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  // L'historique doit commencer par l'utilisateur et alterner.
  while (history.length && history[0].role !== "user") history.shift();
  const messages: Anthropic.MessageParam[] = [];
  for (const m of history) {
    const last = messages[messages.length - 1];
    if (last && last.role === m.role) last.content = `${last.content as string}\n${m.content}`;
    else messages.push({ role: m.role, content: m.content });
  }
  if (!messages.length || messages[messages.length - 1].role !== "user") return jsonError("Aucune question.");

  const form = body.form ? `\nFORMULAIRE OUVERT : ${String(body.form).slice(0, 4000)}` : "";
  const context = `CONTEXTE (données de l'utilisateur, à jour) — page ouverte : ${String(body.path || "/").slice(0, 200)}${form}\n${String(body.context || "").slice(0, 60000)}`;

  try {
    const res = await ai().messages.create({
      model: AI_MODEL,
      max_tokens: 6000,
      system: [
        { type: "text", text: ASSIST_SYSTEM, cache_control: { type: "ephemeral" } },
        { type: "text", text: context },
      ],
      messages,
      output_config: { effort: "low", format: ASSIST_FORMAT },
    });
    if (res.stop_reason === "refusal") {
      return Response.json({ reply: "Je ne peux pas traiter cette demande. Reformulez-la ou utilisez la recherche (Ctrl K).", actions: [] });
    }
    const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    if (res.stop_reason === "max_tokens" || !text) return jsonError("Réponse incomplète de l'IA, réessayez.", 502);
    const out = JSON.parse(text) as { reply: string; actions: { label: string; type: string; path: string; collection: string; fields: unknown[]; lines: unknown[] }[] };
    // Garde-fou : seuls les chemins internes sont acceptés.
    const actions = (out.actions || [])
      .filter((a) =>
        a.type === "navigate"
          ? typeof a.path === "string" && a.path.startsWith("/") && !a.path.startsWith("//")
          : a.type === "highlight"
            ? typeof a.path === "string" && /^[a-z-]{2,40}$/.test(a.path)
            : !!a.collection,
      )
      .slice(0, 4);
    return Response.json({ reply: out.reply || "", actions });
  } catch (e) {
    console.error("assist", e);
    return jsonError(friendlyError(e), 502);
  }
}
