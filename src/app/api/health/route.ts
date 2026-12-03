import { NextResponse } from "next/server";
import { getDatabase, getOllamaBaseUrl } from "@/lib/rag";

export async function GET() {
  const [ollamaResult, neonResult] = await Promise.allSettled([
    fetch(`${getOllamaBaseUrl()}/api/tags`, { cache: "no-store", signal: AbortSignal.timeout(10_000) }),
    (async () => {
      const sql = getDatabase();
      await sql`SELECT 1`;
    })(),
  ]);

  const ollama = ollamaResult.status === "fulfilled"
    ? { ok: ollamaResult.value.ok, status: ollamaResult.value.status }
    : { ok: false, status: 0 };
  const neon = { ok: neonResult.status === "fulfilled" };
  const ok = ollama.ok && neon.ok;

  return NextResponse.json({ ok, ollama, neon }, { status: ok ? 200 : 503 });
}

