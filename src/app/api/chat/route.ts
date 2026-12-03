import { NextResponse } from "next/server";
import { getDatabase, ollamaEmbedding, ollamaGenerateStream, vectorLiteral, type DocumentRow } from "@/lib/rag";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { question?: string };
    const question = body.question?.trim();
    if (!question) return NextResponse.json({ ok: false, error: "Escribe una pregunta técnica." }, { status: 400 });
    if (question.length > 1_000) return NextResponse.json({ ok: false, error: "La pregunta no puede superar 1.000 caracteres." }, { status: 400 });
    const rate = checkRateLimit(request, "chat", 12);
    if (!rate.allowed) return rateLimitResponse(rate.retryAfter);
    const embedding = await ollamaEmbedding(question);
    const sql = getDatabase();
    const rows = (await sql`SELECT id, title, content, metadata, 1 - (embedding <=> ${vectorLiteral(embedding)}::vector) AS similarity FROM documents ORDER BY embedding <=> ${vectorLiteral(embedding)}::vector LIMIT 3`) as DocumentRow[];
    const context = rows.length ? rows.map((row, index) => `[Fuente ${index + 1}] ${row.title}\n${row.content.slice(0, 300)}`).join("\n\n") : "No hay documentación indexada todavía.";
    const prompt = `Eres TelecomRAG, un asistente técnico para ingeniería en telemática especializado en redes, MikroTik RouterOS y fibra óptica GPON.\n\nReglas:\n- Responde en español claro y profesional.\n- Usa únicamente el contexto recuperado para afirmar datos específicos; si falta evidencia, dilo.\n- Explica el razonamiento por capas (física, enlace, red y servicio) cuando aplique.\n- Cita las fuentes usando [Fuente 1], [Fuente 2] o [Fuente 3].\n- No inventes comandos, mediciones ni umbrales del fabricante.\n\nContexto recuperado:\n${context}\n\nPregunta del operador:\n${question}\n\nRespuesta técnica:`;
    const ollamaResponse = await ollamaGenerateStream(prompt);
    const sources = rows.map((row) => ({ id: row.id, title: row.title, content: row.content, metadata: row.metadata, similarity: Number(row.similarity) }));
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const reader = ollamaResponse.body!.getReader();
    const send = (event: string, data: unknown) => encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(send("sources", { sources }));
        void (async () => {
          let buffer = "";
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split("\n");
              buffer = lines.pop() ?? "";
              for (const line of lines) {
                if (!line.trim()) continue;
                const chunk = JSON.parse(line) as { response?: string };
                if (chunk.response) controller.enqueue(send("token", { token: chunk.response }));
              }
            }
            if (buffer.trim()) {
              const chunk = JSON.parse(buffer) as { response?: string };
              if (chunk.response) controller.enqueue(send("token", { token: chunk.response }));
            }
            controller.enqueue(send("done", {}));
          } catch (error) {
            controller.enqueue(send("error", { error: error instanceof Error ? error.message : "La generación se interrumpió." }));
          } finally {
            reader.releaseLock();
            controller.close();
          }
        })();
      },
    });
    return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" } });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Error desconocido al consultar TelecomRAG." }, { status: 500 });
  }
}

