"use client";

import { useEffect, useState } from "react";
import { Mail, Phone } from "lucide-react";
import { clsx } from "clsx";
import {
  PanelEmpty,
  PanelError,
  PanelLoading,
  formatDate,
} from "@/components/admin/PanelFeedback";

type LeadStatus = "nuevo" | "contactado" | "cerrado";

interface Lead {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  instrumentId: string | null;
  instrumentName: string | null;
  message: string | null;
  source: string;
  status: LeadStatus;
  createdAt: number;
}

const STATUS_LABELS: Record<LeadStatus, string> = {
  nuevo: "Nuevo",
  contactado: "Contactado",
  cerrado: "Cerrado",
};

const STATUS_CLASSES: Record<LeadStatus, string> = {
  nuevo: "border-brand-accent/40 bg-brand-accent/10 text-brand-accent",
  contactado: "border-sky-400/40 bg-sky-400/10 text-sky-300",
  cerrado: "border-emerald-400/40 bg-emerald-400/10 text-emerald-300",
};

const STATUSES: LeadStatus[] = ["nuevo", "contactado", "cerrado"];

/**
 * Consultas recibidas: leads capturados antes de derivar a WhatsApp, con su
 * estado de seguimiento editable (nuevo → contactado → cerrado).
 */
export default function LeadsPanel() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    (async () => {
      try {
        const res = await fetch("/api/leads");
        if (res.status === 401) {
          window.location.href = "/admin/login";
          return;
        }
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(data?.error || "No se pudieron leer las consultas");
        }
        if (active) setLeads(Array.isArray(data) ? data : []);
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "No se pudieron leer las consultas"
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

  async function changeStatus(id: string, status: LeadStatus) {
    const previousStatus = leads.find((lead) => lead.id === id)?.status;
    setLeads((list) =>
      list.map((lead) => (lead.id === id ? { ...lead, status } : lead))
    );

    try {
      const res = await fetch(`/api/leads/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error("No se pudo actualizar la consulta");
    } catch (updateError) {
      console.error(updateError);
      // Revertimos SOLO esta fila (otro cambio concurrente no se pisa).
      if (previousStatus) {
        setLeads((list) =>
          list.map((lead) =>
            lead.id === id ? { ...lead, status: previousStatus } : lead
          )
        );
      }
      setError("No se pudo actualizar el estado de la consulta.");
    }
  }

  if (loading) return <PanelLoading label="Cargando consultas…" />;
  if (error && leads.length === 0) return <PanelError message={error} />;
  if (leads.length === 0) {
    return (
      <PanelEmpty>
        Todavía no hay consultas. Se registran cuando alguien clickea un botón
        de WhatsApp y completa el formulario.
      </PanelEmpty>
    );
  }

  return (
    <div className="space-y-4">
      {error && <PanelError message={error} />}

      <div className="overflow-x-auto rounded-2xl border border-white/10">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="bg-white/5 text-xs uppercase tracking-widest text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-semibold">Interesado</th>
              <th className="px-4 py-3 font-semibold">Instrumento</th>
              <th className="px-4 py-3 font-semibold">Mensaje</th>
              <th className="px-4 py-3 font-semibold">Fecha</th>
              <th className="px-4 py-3 font-semibold">Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {leads.map((lead) => (
              <tr key={lead.id} className="bg-white/[0.02] align-top">
                <td className="px-4 py-3">
                  <p className="font-medium text-foreground">{lead.name}</p>
                  <div className="mt-1 space-y-0.5 text-xs text-zinc-400">
                    {lead.email && (
                      <p className="flex items-center gap-1.5">
                        <Mail size={12} aria-hidden="true" />
                        {lead.email}
                      </p>
                    )}
                    {lead.phone && (
                      <p className="flex items-center gap-1.5">
                        <Phone size={12} aria-hidden="true" />
                        {lead.phone}
                      </p>
                    )}
                  </div>
                </td>
                <td className="px-4 py-3 text-zinc-300">
                  {lead.instrumentName ?? <span className="text-zinc-600">—</span>}
                </td>
                <td className="max-w-xs px-4 py-3 text-zinc-400">
                  {lead.message ? (
                    <span className="line-clamp-3">{lead.message}</span>
                  ) : (
                    <span className="text-zinc-600">—</span>
                  )}
                </td>
                <td className="whitespace-nowrap px-4 py-3 tabular-nums text-zinc-400">
                  {formatDate(lead.createdAt)}
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-col gap-2">
                    <span
                      className={clsx(
                        "inline-flex w-fit items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold",
                        STATUS_CLASSES[lead.status]
                      )}
                    >
                      {STATUS_LABELS[lead.status]}
                    </span>
                    <select
                      value={lead.status}
                      onChange={(event) =>
                        changeStatus(lead.id, event.target.value as LeadStatus)
                      }
                      aria-label={`Estado de la consulta de ${lead.name}`}
                      className="rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-xs text-zinc-300 focus:border-brand-accent focus:outline-none"
                    >
                      {STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {STATUS_LABELS[status]}
                        </option>
                      ))}
                    </select>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
