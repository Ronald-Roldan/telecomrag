"use client";

import { FormEvent, useEffect, useState } from "react";
import { BookOpen, ChevronDown, LoaderCircle, RadioTower, RotateCcw, Send, Settings2, ShieldCheck } from "lucide-react";

type Source = { id: string; title: string; content: string; similarity: number; metadata: Record<string, unknown> | null };
type ChatMessage = { role: "user" | "assistant"; content: string; sources?: Source[] };

const starterMessages: ChatMessage[] = [{ role: "assistant", content: "Pregunta sobre redes, MikroTik RouterOS o fibra GPON. Primero inicializa la base y carga los manuales de ejemplo." }];

function readHistory() {
  if (typeof window === "undefined") return [];
  try {
    const stored = JSON.parse(window.localStorage.getItem("telecomrag-history") ?? "[]");
    return Array.isArray(stored) ? stored.filter((item): item is string => typeof item === "string").slice(0, 5) : [];
  } catch {
    return [];
  }
}

export default function Home() {
  const [messages, setMessages] = useState<ChatMessage[]>(starterMessages);
  const [history, setHistory] = useState<string[]>(readHistory);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState<"setup" | "ingest" | "chat" | null>(null);
  const [notice, setNotice] = useState("Listo para configurar");
  const [ollamaOnline, setOllamaOnline] = useState<boolean | null>(null);
  const [adminKey, setAdminKey] = useState("");
  const [showAdminKey, setShowAdminKey] = useState(false);

  useEffect(() => {
    window.localStorage.setItem("telecomrag-history", JSON.stringify(history));
  }, [history]);

  useEffect(() => {
    fetch("/api/health").then((response) => setOllamaOnline(response.ok)).catch(() => setOllamaOnline(false));
  }, []);

  function adminHeaders(): Record<string, string> {
    return adminKey.trim() ? { "x-telecomrag-admin-key": adminKey.trim() } : {};
  }

  function handleAdminError(response: Response) {
    if (response.status === 401) setShowAdminKey(true);
  }

  async function runSetup() {
    setBusy("setup"); setNotice("Inicializando Neon…");
    try {
      const response = await fetch("/api/setup", { method: "POST", headers: adminHeaders() });
      const data = await response.json().catch(() => ({}));
      handleAdminError(response);
      if (!response.ok) throw new Error(data.error ?? "No se pudo inicializar Neon.");
      setNotice("Base de datos lista");
    } catch (error) { setNotice(error instanceof Error ? error.message : "No se pudo inicializar Neon"); }
    finally { setBusy(null); }
  }

  async function runIngest() {
    setBusy("ingest"); setNotice("Cargando manuales y generando embeddings…");
    try {
      const response = await fetch("/api/ingest", { method: "POST", headers: { "Content-Type": "application/json", ...adminHeaders() }, body: JSON.stringify({ seed: true }) });
      const data = await response.json().catch(() => ({}));
      handleAdminError(response);
      if (!response.ok) throw new Error(data.error ?? "No se pudieron cargar los manuales.");
      const skipped = data.skippedChunks ? ` · ${data.skippedChunks} ya existentes` : "";
      setNotice(`${data.insertedChunks ?? 0} fragmentos nuevos${skipped}`);
    } catch (error) { setNotice(error instanceof Error ? error.message : "No se pudieron cargar los manuales"); }
    finally { setBusy(null); }
  }

  function updateLastAssistant(update: (message: ChatMessage) => ChatMessage) {
    setMessages((current) => {
      const last = current[current.length - 1];
      if (!last || last.role !== "assistant") return current;
      return [...current.slice(0, -1), update(last)];
    });
  }

  function rememberQuestion(value: string) {
    setHistory((current) => [value, ...current.filter((item) => item !== value)].slice(0, 5));
  }

  async function submitQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const currentQuestion = question.trim();
    if (!currentQuestion || busy) return;
    setQuestion(""); setBusy("chat"); rememberQuestion(currentQuestion);
    setMessages((current) => [...current, { role: "user", content: currentQuestion }, { role: "assistant", content: "" }]);
    try {
      const response = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: currentQuestion }) });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error ?? "No se pudo consultar el motor RAG.");
      }
      if (!response.body) throw new Error("El servidor no devolvió una respuesta de chat.");
      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.includes("text/event-stream")) {
        const data = await response.json() as { answer?: string; sources?: Source[] };
        updateLastAssistant((message) => ({ ...message, content: data.answer ?? "Sin respuesta.", sources: data.sources }));
      } else {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        const consumeEvent = (rawEvent: string) => {
          let event = "message";
          let rawData = "";
          for (const line of rawEvent.split("\n")) {
            if (line.startsWith("event:")) event = line.slice(6).trim();
            if (line.startsWith("data:")) rawData += line.slice(5).trim();
          }
          if (!rawData) return;
          const data = JSON.parse(rawData) as { token?: string; sources?: Source[]; error?: string };
          if (event === "sources" && data.sources) updateLastAssistant((message) => ({ ...message, sources: data.sources }));
          if (event === "token" && data.token) updateLastAssistant((message) => ({ ...message, content: message.content + data.token }));
          if (event === "error") throw new Error(data.error ?? "La generación se interrumpió.");
        };
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split("\n\n");
          buffer = events.pop() ?? "";
          for (const rawEvent of events) consumeEvent(rawEvent);
        }
        if (buffer.trim()) consumeEvent(buffer);
      }
      setNotice("Respuesta generada");
    } catch (error) {
      updateLastAssistant((message) => ({ ...message, content: error instanceof Error ? error.message : "No se pudo consultar el motor RAG." }));
      setNotice("Revisa la conexión con Neon y Ollama");
    } finally { setBusy(null); }
  }

  function clearConversation() {
    if (busy) return;
    setMessages(starterMessages); setNotice("");
  }

  return (
    <main className="min-h-screen bg-[#08111a] text-slate-100">
      <div className="flex min-h-screen w-full flex-col bg-[#0b151f] md:flex-row">
        <aside className="flex w-full shrink-0 flex-col border-b border-white/[0.07] bg-[#0d1924] md:w-60 md:border-b-0 md:border-r">
          <div className="border-b border-white/[0.07] px-5 py-5">
            <div className="flex items-center gap-2.5"><RadioTower size={20} className="text-cyan-300" /><span className="font-semibold tracking-tight">Telecom<span className="text-cyan-300">RAG</span></span></div>
            <div className="mt-4 flex items-center gap-2 text-xs text-slate-400"><span className={`h-2 w-2 rounded-full ${ollamaOnline ? "bg-emerald-400" : ollamaOnline === false ? "bg-amber-400" : "bg-slate-500"}`} />{ollamaOnline ? "Ollama conectado" : ollamaOnline === false ? "Ollama sin respuesta" : "Comprobando Ollama…"}</div>
          </div>
          <div className="flex-1 px-4 py-5">
            <p className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">Configuración</p>
            <div className="space-y-2">
              <button onClick={runSetup} disabled={Boolean(busy)} className="flex w-full items-center gap-2.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-2.5 text-left text-xs text-slate-300 transition hover:border-cyan-300/30 hover:text-white disabled:cursor-wait disabled:opacity-50"><span className="text-cyan-300">{busy === "setup" ? <LoaderCircle size={15} className="animate-spin" /> : <Settings2 size={15} />}</span><span>Inicializar DB</span></button>
              <button onClick={runIngest} disabled={Boolean(busy)} className="flex w-full items-center gap-2.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-2.5 text-left text-xs text-slate-300 transition hover:border-cyan-300/30 hover:text-white disabled:cursor-wait disabled:opacity-50"><span className="text-cyan-300">{busy === "ingest" ? <LoaderCircle size={15} className="animate-spin" /> : <BookOpen size={15} />}</span><span>Cargar manuales demo</span></button>
            </div>
            {showAdminKey && <div className="mt-3 rounded-lg border border-amber-300/20 bg-amber-300/[0.05] p-2.5"><label className="mb-1.5 flex items-center gap-1.5 text-[10px] text-amber-200"><ShieldCheck size={12} /> Clave admin</label><input type="password" value={adminKey} onChange={(event) => setAdminKey(event.target.value)} placeholder="APP_ADMIN_KEY" className="w-full rounded border border-white/10 bg-black/20 px-2 py-1.5 text-xs text-slate-200 outline-none focus:border-cyan-300/40" /></div>}
            {history.length > 0 && <div className="mt-7"><p className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">Recientes</p><div className="space-y-1">{history.map((item) => <button key={item} onClick={() => setQuestion(item)} className="block w-full truncate rounded px-2 py-1.5 text-left text-[11px] text-slate-500 transition hover:bg-white/[0.04] hover:text-slate-300">{item}</button>)}</div></div>}
          </div>
        </aside>
        <section className="flex min-h-screen min-w-0 flex-1 flex-col">
          <header className="flex items-center justify-between border-b border-white/[0.07] px-5 py-4 sm:px-8"><div><p className="text-[10px] uppercase tracking-[0.18em] text-cyan-300/70">Asistente técnico</p><h1 className="mt-1 text-lg font-semibold text-white">Diagnóstico de redes</h1></div><div className="flex items-center gap-4 text-right text-[10px] text-slate-500"><div><p className="font-mono text-slate-300">llama3.2</p><p>RAG · top 3 fuentes</p></div><button onClick={clearConversation} disabled={Boolean(busy)} className="rounded-lg border border-white/[0.08] p-2 text-slate-500 transition hover:border-cyan-300/30 hover:text-cyan-200 disabled:opacity-40" aria-label="Nueva conversación" title="Nueva conversación"><RotateCcw size={14} /></button></div></header>
          <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8"><div className="mx-auto max-w-3xl space-y-5">{messages.map((message, index) => <article key={`${message.role}-${index}`} className={message.role === "user" ? "flex justify-end" : "flex justify-start"}><div className={`max-w-2xl ${message.role === "user" ? "w-fit" : "w-full"}`}><div className={`rounded-2xl px-4 py-3 text-sm leading-6 ${message.role === "user" ? "rounded-br-md bg-cyan-300 text-[#06121b]" : "rounded-tl-md border border-white/[0.08] bg-[#111f2b] text-slate-300"}`}><p className="whitespace-pre-wrap">{message.content || (busy === "chat" ? "Generando respuesta…" : "")}</p></div>{message.role === "assistant" && message.sources && message.sources.length > 0 && <div className="mt-2 space-y-1.5">{message.sources.map((source, sourceIndex) => <details key={source.id} className="group rounded-lg border border-white/[0.07] bg-[#0e1a25]"><summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-xs text-slate-400"><span className="min-w-0 flex-1 truncate">Fuente {sourceIndex + 1} · {source.title}</span><span className="font-mono text-[10px] text-emerald-300">{Math.max(0, source.similarity * 100).toFixed(0)}%</span><ChevronDown size={13} className="text-slate-600 transition group-open:rotate-180" /></summary><div className="border-t border-white/[0.07] px-3 py-2.5 text-xs leading-5 text-slate-500">{source.content}</div></details>)}</div>}</div></article>)}{busy === "chat" && <div className="flex items-center gap-2 text-xs text-slate-500"><LoaderCircle size={15} className="animate-spin text-cyan-300" /> Consultando documentación en tiempo real…</div>}</div></div>
          <div className="border-t border-white/[0.07] bg-[#0d1924] px-4 py-4 sm:px-8"><div className="mx-auto max-w-3xl"><p aria-live="polite" className="sr-only">{notice}</p><form onSubmit={submitQuestion} className="flex items-center gap-2 rounded-xl border border-white/[0.1] bg-[#111f2b] p-1.5 focus-within:border-cyan-300/40"><input value={question} onChange={(event) => setQuestion(event.target.value)} disabled={Boolean(busy)} placeholder="Escribe una pregunta técnica…" className="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-sm text-slate-200 outline-none placeholder:text-slate-600 disabled:opacity-50" /><button type="submit" disabled={!question.trim() || Boolean(busy)} aria-label="Enviar pregunta" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-cyan-300 text-[#06121b] transition hover:bg-cyan-200 disabled:cursor-not-allowed disabled:opacity-30"><Send size={15} /></button></form></div></div>
        </section>
      </div>
    </main>
  );
}
