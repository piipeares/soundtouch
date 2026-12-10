"use client";

import { useEffect, useState } from "react";
import { Mail, UserRound } from "lucide-react";
import {
  PanelEmpty,
  PanelError,
  PanelLoading,
  formatDate,
} from "@/components/admin/PanelFeedback";

interface Client {
  id: string;
  email: string;
  name: string | null;
  createdAt: number;
}

/**
 * Clientes registrados: cuentas creadas en el sitio (email + nombre de
 * perfil). La API nunca devuelve hashes ni datos sensibles.
 */
export default function ClientsPanel() {
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    (async () => {
      try {
        const res = await fetch("/api/admin/clients");
        if (res.status === 401) {
          window.location.href = "/admin/login";
          return;
        }
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(data?.error || "No se pudieron leer los clientes");
        }
        if (active) setClients(Array.isArray(data) ? data : []);
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "No se pudieron leer los clientes"
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  if (loading) return <PanelLoading label="Cargando clientes…" />;
  if (error) return <PanelError message={error} />;
  if (clients.length === 0) {
    return (
      <PanelEmpty>
        Todavía no hay clientes registrados. Aparecerán acá cuando alguien cree
        su cuenta.
      </PanelEmpty>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-white/10">
      <table className="w-full text-left text-sm">
        <thead className="bg-white/5 text-xs uppercase tracking-widest text-zinc-400">
          <tr>
            <th className="px-4 py-3 font-semibold">Cliente</th>
            <th className="hidden px-4 py-3 font-semibold sm:table-cell">Email</th>
            <th className="px-4 py-3 text-right font-semibold">Registro</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {clients.map((client) => (
            <tr key={client.id} className="bg-white/[0.02]">
              <td className="px-4 py-3">
                <span className="flex items-center gap-2 text-foreground">
                  <UserRound size={16} className="text-brand-accent" aria-hidden="true" />
                  {client.name?.trim() || "Sin nombre"}
                </span>
                <span className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-500 sm:hidden">
                  <Mail size={12} aria-hidden="true" />
                  {client.email}
                </span>
              </td>
              <td className="hidden px-4 py-3 text-zinc-400 sm:table-cell">
                {client.email}
              </td>
              <td className="px-4 py-3 text-right tabular-nums text-zinc-400">
                {formatDate(client.createdAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
