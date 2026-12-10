"use client";

import { useEffect, useState } from "react";
import { clsx } from "clsx";
import {
  PanelEmpty,
  PanelError,
  PanelLoading,
  formatDate,
} from "@/components/admin/PanelFeedback";

type ReservationStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "expired"
  | "cancelled";

interface Reservation {
  id: string;
  instrumentId: string;
  instrumentName: string;
  userEmail: string | null;
  customerName: string | null;
  customerPhone: string | null;
  amount: number;
  currency: string;
  depositPercent: number | null;
  status: ReservationStatus;
  createdAt: number;
}

const STATUS_LABELS: Record<ReservationStatus, string> = {
  pending: "Pendiente",
  approved: "Aprobada",
  rejected: "Rechazada",
  expired: "Vencida",
  cancelled: "Cancelada",
};

const STATUS_CLASSES: Record<ReservationStatus, string> = {
  pending: "border-amber-400/40 bg-amber-400/10 text-amber-300",
  approved: "border-emerald-400/40 bg-emerald-400/10 text-emerald-300",
  rejected: "border-red-400/40 bg-red-400/10 text-red-300",
  expired: "border-zinc-500/40 bg-zinc-500/10 text-zinc-300",
  cancelled: "border-zinc-500/40 bg-zinc-500/10 text-zinc-300",
};

function formatAmount(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("es-AR", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${currency} ${amount}`;
  }
}

/**
 * Reservas y señas: lectura de las reservas creadas vía Mercado Pago con su
 * estado de pago. La creación/cobro vive en el checkout (env-gated).
 */
export default function ReservationsPanel() {
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    (async () => {
      try {
        const res = await fetch("/api/reservations");
        if (res.status === 401) {
          window.location.href = "/admin/login";
          return;
        }
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(data?.error || "No se pudieron leer las reservas");
        }
        if (active) setReservations(Array.isArray(data) ? data : []);
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "No se pudieron leer las reservas"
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

  if (loading) return <PanelLoading label="Cargando reservas…" />;
  if (error) return <PanelError message={error} />;
  if (reservations.length === 0) {
    return (
      <PanelEmpty>
        Todavía no hay reservas. Se crean cuando un cliente inicia la Reserva
        Flex desde la ficha de un instrumento.
      </PanelEmpty>
    );
  }

  return (
    <div className="overflow-x-auto rounded-2xl border border-white/10">
      <table className="w-full min-w-[680px] text-left text-sm">
        <thead className="bg-white/5 text-xs uppercase tracking-widest text-zinc-400">
          <tr>
            <th className="px-4 py-3 font-semibold">Instrumento</th>
            <th className="px-4 py-3 font-semibold">Cliente</th>
            <th className="px-4 py-3 font-semibold">Seña</th>
            <th className="px-4 py-3 font-semibold">Fecha</th>
            <th className="px-4 py-3 font-semibold">Estado</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {reservations.map((reservation) => (
            <tr key={reservation.id} className="bg-white/[0.02]">
              <td className="px-4 py-3 text-foreground">
                {reservation.instrumentName}
              </td>
              <td className="px-4 py-3">
                <p className="text-zinc-300">
                  {reservation.customerName ?? "Sin nombre"}
                </p>
                <p className="text-xs text-zinc-500">
                  {reservation.userEmail ?? reservation.customerPhone ?? "—"}
                </p>
              </td>
              <td className="whitespace-nowrap px-4 py-3 tabular-nums text-zinc-300">
                {formatAmount(reservation.amount, reservation.currency)}
                {reservation.depositPercent !== null && (
                  <span className="ml-1 text-xs text-zinc-500">
                    ({reservation.depositPercent}%)
                  </span>
                )}
              </td>
              <td className="whitespace-nowrap px-4 py-3 tabular-nums text-zinc-400">
                {formatDate(reservation.createdAt)}
              </td>
              <td className="px-4 py-3">
                <span
                  className={clsx(
                    "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold",
                    STATUS_CLASSES[reservation.status]
                  )}
                >
                  {STATUS_LABELS[reservation.status]}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
