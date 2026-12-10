"use client";

import type { ReactNode } from "react";
import { Loader2, Inbox } from "lucide-react";

/** Estado de carga compartido por los paneles del admin. */
export function PanelLoading({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] py-16 text-zinc-400">
      <Loader2 size={20} className="animate-spin text-brand-accent" aria-hidden="true" />
      <span className="text-sm">{label}</span>
    </div>
  );
}

/** Error de carga de un panel. */
export function PanelError({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-red-500/50 bg-red-500/10 p-4 text-sm text-red-400"
    >
      {message}
    </div>
  );
}

/** Estado vacío de un panel. */
export function PanelEmpty({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/10 bg-white/[0.02] py-16 text-center text-zinc-400">
      <Inbox size={28} aria-hidden="true" />
      <p className="max-w-sm text-sm">{children}</p>
    </div>
  );
}

/** Fecha corta en español (es-AR), sin depender del locale del navegador. */
export function formatDate(timestamp: number): string {
  return new Intl.DateTimeFormat("es-AR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(timestamp));
}
