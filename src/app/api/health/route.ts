import { NextResponse } from "next/server";
import { getOllamaBaseUrl } from "@/lib/rag";

export async function GET() {
  try {
    const response = await fetch(`${getOllamaBaseUrl()}/api/tags`, { cache: "no-store" });
    return NextResponse.json({ ok: response.ok, status: response.status }, { status: response.ok ? 200 : 503 });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Ollama no está disponible." }, { status: 503 });
  }
}

