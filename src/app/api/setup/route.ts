import { NextResponse } from "next/server";
import { contentHash, getAdminKeyError, getDatabase } from "@/lib/rag";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit";

export async function POST(request: Request) {
  try {
    const rate = checkRateLimit(request, "setup", 4);
    if (!rate.allowed) return rateLimitResponse(rate.retryAfter);
    const authError = getAdminKeyError(request);
    if (authError) return NextResponse.json({ ok: false, error: authError }, { status: 401 });
    const sql = getDatabase();
    await sql`CREATE EXTENSION IF NOT EXISTS vector;`;
    await sql`CREATE TABLE IF NOT EXISTS documents (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), title TEXT NOT NULL, content TEXT NOT NULL, metadata JSONB NOT NULL DEFAULT '{}'::jsonb, embedding vector(768) NOT NULL, content_hash TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());`;
    await sql`ALTER TABLE documents ADD COLUMN IF NOT EXISTS content_hash TEXT;`;
    const pendingRows = (await sql`SELECT id, title, content FROM documents WHERE content_hash IS NULL`) as Array<{ id: string; title: string; content: string }>;
    for (const row of pendingRows) {
      const hash = await contentHash(row.title, row.content);
      await sql`UPDATE documents AS target SET content_hash = ${hash} WHERE target.id = ${row.id} AND target.content_hash IS NULL AND NOT EXISTS (SELECT 1 FROM documents AS existing WHERE existing.content_hash = ${hash})`;
    }
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS documents_content_hash_unique ON documents (content_hash);`;
    await sql`CREATE INDEX IF NOT EXISTS documents_embedding_idx ON documents USING hnsw (embedding vector_cosine_ops);`;
    return NextResponse.json({ ok: true, message: "Neon está lista para TelecomRAG.", backfilledHashes: pendingRows.length });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Error desconocido al inicializar Neon." }, { status: 500 });
  }
}

