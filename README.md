# TelecomRAG

Asistente técnico RAG para un portafolio de Ingeniería en Telemática. Consulta documentación de redes, MikroTik RouterOS y fibra óptica GPON usando Next.js, Neon PostgreSQL con `pgvector` y Ollama ejecutándose en Google Colab.

## Arquitectura

```text
┌──────────────────────────┐       HTTPS        ┌────────────────────────────┐
│  Navegador / Vercel      │ ◄────────────────► │  Next.js App Router        │
│  UI NOC oscura           │                    │  /api/setup /ingest /chat  │
└─────────────┬────────────┘                    └──────────┬─────────┬─────────┘
              │                                            │ SQL     │ HTTP
              │                                            ▼         ▼
              │                                  ┌──────────────┐  ┌──────────────┐
              │                                  │ Neon         │  │ Ollama       │
              │                                  │ PostgreSQL   │  │ Colab        │
              │                                  │ pgvector 768 │  │ llama3.2      │
              │                                  └──────────────┘  │ nomic-embed  │
              │                                                   └──────┬───────┘
              │                                                          │
              └───────────────────────────── cloudflared HTTPS tunnel ───┘
```

## Requisitos

- Node.js 20.9 o superior y npm.
- Una base gratuita en [Neon](https://neon.tech/), con su `DATABASE_URL`.
- Una sesión activa de Google Colab para Ollama. El script instala `llama3.2`, `nomic-embed-text` y crea un túnel temporal.
- Una cuenta de Vercel para el despliegue.

## Desarrollo local

```bash
npm install
copy .env.example .env.local    # PowerShell: Copy-Item .env.example .env.local
```

Edita `.env.local` con `DATABASE_URL` y `OLLAMA_BASE_URL`. En producción, `APP_ADMIN_KEY` es obligatoria: usa una clave larga y privada para proteger la inicialización e ingesta. En local puede quedar vacía para facilitar las pruebas. Inicia la aplicación:

```bash
npm run dev
```

Abre [http://localhost:3001](http://localhost:3001). El proyecto usa el puerto 3001 en desarrollo para evitar conflictos con otros servidores locales. Verifica la compilación de producción con `npm run build` y `npm run start`.

## Conectar Ollama desde Google Colab

1. Abre `colab/ollama_cloud_server.py` en un notebook de Google Colab. Puedes subirlo desde el panel de archivos o pegarlo en una celda.
2. Ejecuta el script. Instalará Ollama y `cloudflared`, descargará `llama3.2` y `nomic-embed-text`, y mostrará una URL `https://...trycloudflare.com`.
3. Copia esa URL sin la barra final a `OLLAMA_BASE_URL` en `.env.local` para desarrollo o en las variables de entorno del proyecto de Vercel.
4. Mantén la pestaña de Colab y la sesión de ejecución activas: el túnel gratuito se cierra cuando el runtime se detiene.

## Inicializar Neon e indexar manuales

No necesitas ejecutar SQL manualmente. En la interfaz pulsa **1. Inicializar DB** y después **2. Cargar Manuales**. La primera ruta crea `vector`, `documents` y el índice HNSW de distancia coseno; la segunda ingiere el dataset demo de RouterOS y GPON, lo divide en fragmentos, genera embeddings de 768 dimensiones y los almacena.

Para ingerir un manual propio:

```bash
curl -X POST http://localhost:3001/api/ingest \
  -H "Content-Type: application/json" \
  -d '{"title":"Manual OLT","content":"Texto técnico...","metadata":{"topic":"gpon"}}'
```

## Desplegar en Vercel

1. Sube este repositorio a GitHub o impórtalo directamente en Vercel.
2. Crea un proyecto nuevo e importa el repositorio. Se detectará Next.js; conserva el comando de build `npm run build`.
3. En **Settings → Environment Variables**, añade `DATABASE_URL`, `OLLAMA_BASE_URL` y una `APP_ADMIN_KEY` privada. La aplicación rechaza `/api/setup` y `/api/ingest` en producción si falta esa clave. Introdúcela en el panel cuando la interfaz la solicite para inicializar o ingerir.
4. Despliega. Cuando termine, abre la URL pública y pulsa los dos botones de configuración en orden.
5. Para una nueva sesión de Colab, reemplaza `OLLAMA_BASE_URL` en Vercel y haz un redeploy para usar el túnel nuevo.

## Rutas API

| Método | Ruta | Función |
|---|---|---|
| `POST` | `/api/setup` | Crea extensión, tabla e índice vectorial en Neon. |
| `POST` | `/api/ingest` | Ingiere texto propio o `{ "seed": true }`. |
| `POST` | `/api/chat` | Embedding de pregunta, búsqueda coseno top-3 y generación en streaming SSE. |
| `GET` | `/api/health` | Comprueba por separado Ollama y Neon, y devuelve el estado combinado. |

## Consideraciones de producción

- Cloudflared Quick Tunnel es temporal y está pensado para demo/portafolio. Para operación permanente usa un endpoint Ollama administrado o un túnel autenticado.
- `/api/setup` y `/api/ingest` requieren `x-telecomrag-admin-key` en producción y tienen un límite básico de solicitudes. La ingesta usa hashes para no duplicar fragmentos.
- `/api/chat` aplica un límite básico por IP para evitar abuso accidental del túnel de Ollama. Para una operación multi-instancia, reemplázalo por un rate limiter distribuido.
- Las respuestas del asistente se muestran con Markdown/GFM para conservar comandos, listas y pasos técnicos.
- Los umbrales de potencia GPON dependen de la clase óptica y del fabricante; TelecomRAG evita inventar un valor universal.
- Nunca observes directamente un conector de fibra y respeta los procedimientos de seguridad del laboratorio.

