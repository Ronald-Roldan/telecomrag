import { NextResponse } from "next/server";
import { contentHash, getAdminKeyError, getDatabase, ollamaEmbedding, SAMPLE_DOCUMENTS, splitIntoChunks, vectorLiteral } from "@/lib/rag";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit";

type IngestBody = { title?: string; content?: string; metadata?: Record<string, unknown>; seed?: boolean };

export async function POST(request: Request) {
  try {
    const rate = checkRateLimit(request, "ingest", 4);
    if (!rate.allowed) return rateLimitResponse(rate.retryAfter);
    const authError = getAdminKeyError(request);
    if (authError) return NextResponse.json({ ok: false, error: authError }, { status: 401 });
    const body = (await request.json().catch(() => ({}))) as IngestBody;
    const title = body.title?.trim();
    const content = body.content?.trim();
    if (title && title.length > 200) return NextResponse.json({ ok: false, error: "El título no puede superar 200 caracteres." }, { status: 400 });
    if (content && content.length > 100_000) return NextResponse.json({ ok: false, error: "El contenido no puede superar 100.000 caracteres." }, { status: 413 });
    const sources = body.seed ? SAMPLE_DOCUMENTS : title && content ? [{ title, content, metadata: body.metadata ?? { topic: "custom" } }] : [];
    if (!sources.length) return NextResponse.json({ ok: false, error: "Envía title + content o usa { seed: true }." }, { status: 400 });
    const sql = getDatabase();
    let insertedChunks = 0;
    let skippedChunks = 0;
    const documents: Array<{ title: string; chunks: number }> = [];
    for (const source of sources) {
      const chunks = splitIntoChunks(source.content);
      for (const [index, chunk] of chunks.entries()) {
        const hash = await contentHash(source.title, chunk);
        const existing = await sql`SELECT 1 FROM documents WHERE content_hash = ${hash} OR (title = ${source.title} AND content = ${chunk}) LIMIT 1`;
        if (existing.length) {
          skippedChunks += 1;
          continue;
        }
        const embedding = await ollamaEmbedding(chunk);
        const inserted = await sql`INSERT INTO documents (title, content, metadata, embedding, content_hash) VALUES (${source.title}, ${chunk}, ${JSON.stringify({ ...source.metadata, chunk: index + 1, totalChunks: chunks.length })}::jsonb, ${vectorLiteral(embedding)}::vector, ${hash}) ON CONFLICT (content_hash) DO NOTHING RETURNING id`;
        if (inserted.length) insertedChunks += 1;
        else skippedChunks += 1;
      }
      documents.push({ title: source.title, chunks: chunks.length });
    }
    return NextResponse.json({ ok: true, insertedChunks, skippedChunks, documents });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Error desconocido al ingerir documentación." }, { status: 500 });
  }
}

