import { neon } from "@neondatabase/serverless";

export type DocumentRow = {
  id: string;
  title: string;
  content: string;
  metadata: Record<string, unknown> | null;
  similarity: number | string;
};

export function getDatabase() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Falta la variable de entorno DATABASE_URL.");
  return neon(connectionString);
}

export function getOllamaBaseUrl() {
  const baseUrl = process.env.OLLAMA_BASE_URL?.trim();
  if (!baseUrl) throw new Error("Falta la variable de entorno OLLAMA_BASE_URL.");
  return baseUrl.replace(/\/$/, "");
}

export function getAdminKeyError(request: Request) {
  const expectedKey = process.env.APP_ADMIN_KEY?.trim();
  if (!expectedKey) {
    return process.env.NODE_ENV === "production"
      ? "APP_ADMIN_KEY no está configurada en producción. Añádela en Vercel antes de usar este endpoint."
      : null;
  }
  const providedKey = request.headers.get("x-telecomrag-admin-key")?.trim();
  return providedKey === expectedKey ? null : "Este endpoint requiere una APP_ADMIN_KEY válida.";
}

export async function ollamaEmbedding(input: string) {
  const response = await fetch(`${getOllamaBaseUrl()}/api/embeddings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: "nomic-embed-text", prompt: input }),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Ollama embeddings respondió ${response.status}: ${await response.text()}`);
  const data = (await response.json()) as { embedding?: number[] };
  if (!data.embedding || data.embedding.length !== 768) {
    throw new Error(`Se esperaba un embedding de 768 dimensiones y se recibió ${data.embedding?.length ?? 0}.`);
  }
  return data.embedding;
}

export async function ollamaGenerate(prompt: string) {
  const response = await fetch(`${getOllamaBaseUrl()}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: "llama3.2", prompt, stream: false, options: { temperature: 0.2, num_ctx: 2048, num_predict: 256 } }),
    signal: AbortSignal.timeout(120_000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Ollama generate respondió ${response.status}: ${await response.text()}`);
  const data = (await response.json()) as { response?: string };
  return data.response?.trim() || "Ollama no devolvió una respuesta.";
}

export async function ollamaGenerateStream(prompt: string) {
  const response = await fetch(`${getOllamaBaseUrl()}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: "llama3.2", prompt, stream: true, options: { temperature: 0.2, num_ctx: 2048, num_predict: 256 } }),
    signal: AbortSignal.timeout(120_000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Ollama generate respondió ${response.status}: ${await response.text()}`);
  if (!response.body) throw new Error("Ollama no devolvió un canal de respuesta.");
  return response;
}

export async function contentHash(title: string, content: string) {
  const data = new TextEncoder().encode(`${title.trim()}\n${content.trim()}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function vectorLiteral(values: number[]) { return `[${values.join(",")}]`; }

export function splitIntoChunks(text: string, maxCharacters = 1200, overlap = 180) {
  const normalized = text.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").trim();
  if (!normalized) return [];
  const chunks: string[] = [];
  let start = 0;
  while (start < normalized.length) {
    let end = Math.min(start + maxCharacters, normalized.length);
    if (end < normalized.length) {
      const boundary = normalized.lastIndexOf("\n", end);
      const sentenceBoundary = normalized.lastIndexOf(". ", end);
      const bestBoundary = Math.max(boundary, sentenceBoundary);
      if (bestBoundary > start + Math.floor(maxCharacters * 0.55)) end = bestBoundary + (bestBoundary === sentenceBoundary ? 1 : 0);
    }
    chunks.push(normalized.slice(start, end).trim());
    if (end >= normalized.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return chunks.filter(Boolean);
}

export const SAMPLE_DOCUMENTS = [
  {
    title: "MikroTik RouterOS · Diagnóstico de conectividad",
    metadata: { topic: "mikrotik", version: "RouterOS v7", source: "manual-demo" },
    content: `Para diagnosticar conectividad en RouterOS v7 comienza por separar capa física, enlace, red y servicio. Usa /interface print stats para observar RX/TX, errores y drops; /interface ethernet monitor ether1 once para revisar negociación, velocidad y dúplex. Comprueba direccionamiento con /ip address print detail y la ruta efectiva con /ip route print detail where dst-address=0.0.0.0/0.\n\nLa prueba /ping 8.8.8.8 count=5 interface=ether1 confirma salida IP, mientras que /ping google.com valida resolución DNS además de conectividad. Revisa /ip dns print y /ip firewall filter print stats si hay paquetes descartados. En producción, documenta la interfaz, hora, contador observado y cambio realizado antes de reiniciar servicios.`,
  },
  {
    title: "MikroTik RouterOS · NAT, DHCP y firewall",
    metadata: { topic: "mikrotik", version: "RouterOS v7", source: "manual-demo" },
    content: `En un router de borde, el flujo típico es WAN en ether1, LAN en bridge y una regla srcnat masquerade para las subredes privadas. Verifica el pool con /ip pool print, las concesiones con /ip dhcp-server lease print y que el servidor escuche en la interfaz LAN con /ip dhcp-server print detail.\n\nLas reglas de firewall se procesan de arriba hacia abajo. Mantén establecidas y relacionadas antes de las reglas de descarte, limita el acceso de gestión a una red de administración y habilita comentarios que expliquen cada regla. Usa /ip firewall connection print y los contadores de /ip firewall filter print stats para localizar dónde se corta una sesión. No borres reglas en producción sin exportar antes la configuración con /export file=backup-previo.`,
  },
  {
    title: "GPON · Diagnóstico de potencia óptica y ONT",
    metadata: { topic: "fibra-gpon", source: "manual-demo" },
    content: `En una red GPON, la potencia óptica debe analizarse desde la OLT hacia la ONT y compararse con el presupuesto óptico del diseño. Una ONT con LOS rojo o intermitente puede tener fibra desconectada, conector contaminado, macrocurvatura, mala fusión o una potencia fuera del rango del fabricante.\n\nRegistra potencia de transmisión y recepción en OLT y ONT, número de serie, PON, distancia estimada y hora. Limpia e inspecciona conectores antes de repetir la medición; no mires nunca dentro de un conector óptico. Si la atenuación aumenta después de manipular el tendido, busca dobleces cerrados, adaptadores flojos y empalmes con pérdida. Contrasta el nivel recibido con el umbral de alarma del equipo, no con un valor universal, porque la clase óptica y la longitud del enlace cambian el diagnóstico.`,
  },
  {
    title: "GPON · Árbol de decisión para una ONT sin servicio",
    metadata: { topic: "fibra-gpon", source: "manual-demo" },
    content: `Si una ONT no tiene servicio, confirma primero alimentación y LEDs. Con LOS activo, enfoca la revisión en la capa óptica: patch cord, roseta, caja NAP, splitters, fusiones y puerto PON. Si la ONT registra pero no obtiene servicio, valida autenticación por serial o LOID, perfil de línea, VLAN de servicio y asociación al bridge.\n\nCuando hay potencia correcta pero no navegación, revisa DHCP o PPPoE, VLAN tagging, estado del puerto LAN y la política de servicio. Realiza una prueba por etapas: potencia, registro GPON, asignación de VLAN, IP de cliente, gateway y DNS. Conserva mediciones antes y después de cada intervención para poder distinguir una falla reparada de una falla intermitente.`,
  },
];

