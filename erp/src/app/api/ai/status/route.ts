import { AI_MODEL, aiConfigured } from "@/lib/ai-server";

export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ enabled: aiConfigured(), model: aiConfigured() ? AI_MODEL : null }, { headers: { "cache-control": "no-store" } });
}
