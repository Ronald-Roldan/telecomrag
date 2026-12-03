import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "TelecomRAG · NOC Intelligence", description: "Asistente técnico RAG para redes, MikroTik RouterOS y fibra óptica GPON." };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="es" className="h-full antialiased"><body className="min-h-full">{children}</body></html>;
}

