"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Loader2, ShieldCheck, X } from "lucide-react";
import { useAccount } from "@/context/AccountContext";

interface ReserveButtonProps {
  instrumentId: string;
  instrumentName: string;
  depositPercent: number;
  /** Seña en USD (informativa). */
  depositUsd: string;
  /** Seña en ARS (la que cobra Mercado Pago). */
  depositArs: string;
}

/**
 * Reserva Flex: abre un formulario mínimo y crea el checkout de Mercado Pago.
 * Si el cliente no tiene sesión, la API responde 401 y lo mandamos a /login
 * con returnTo a esta ficha.
 */
export default function ReserveButton({
  instrumentId,
  instrumentName,
  depositPercent,
  depositUsd,
  depositArs,
}: ReserveButtonProps) {
  const { name, email, authenticated } = useAccount();
  const [open, setOpen] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previous;
    };
  }, [open]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    if (!authenticated) {
      window.location.href = `/login?returnTo=/producto/${encodeURIComponent(
        instrumentId
      )}`;
      return;
    }

    const cleanName = customerName.trim();
    const cleanPhone = customerPhone.trim();
    if (cleanName.length < 2) {
      setError("Ingresá tu nombre.");
      return;
    }
    if (cleanPhone.length < 6) {
      setError("Ingresá un teléfono de contacto.");
      return;
    }

    setSubmitting(true);
    setError("");

    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instrumentId,
          customerName: cleanName,
          customerPhone: cleanPhone,
        }),
      });
      const data = await res.json().catch(() => null);

      if (res.status === 401) {
        window.location.href = `/login?returnTo=/producto/${encodeURIComponent(
          instrumentId
        )}`;
        return;
      }
      if (!res.ok || !data?.initPoint) {
        setError(data?.error || "No se pudo iniciar la reserva.");
        setSubmitting(false);
        return;
      }

      // Redirección al checkout de Mercado Pago.
      window.location.assign(data.initPoint as string);
    } catch (submitError) {
      console.error("[reserve] checkout falló:", submitError);
      setError("Error de conexión. Intentá de nuevo.");
      setSubmitting(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setCustomerName(name?.trim() || "");
          setError("");
          setSubmitting(false);
          setOpen(true);
        }}
        className="inline-flex items-center justify-center gap-2 rounded-full border border-brand-accent/60 px-6 py-3 text-sm font-semibold text-brand-accent transition-colors hover:bg-brand-accent hover:text-brand-black"
      >
        <ShieldCheck size={18} aria-hidden="true" />
        Reservar con seña ({depositPercent}%)
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[100] flex items-end justify-center bg-black/70 p-4 backdrop-blur-sm sm:items-center"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reserve-title"
            className="w-full max-w-md rounded-2xl border border-white/10 bg-[#151517] p-6 shadow-2xl"
          >
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <h2
                  id="reserve-title"
                  className="font-display text-lg font-bold text-foreground"
                >
                  Reserva Flex
                </h2>
                <p className="mt-1 text-sm text-zinc-400">
                  Asegurá {instrumentName} con una seña del {depositPercent}%.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Cerrar"
                className="rounded-full p-1.5 text-zinc-400 transition-colors hover:bg-white/10 hover:text-foreground"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="mb-4 rounded-xl border border-brand-accent/30 bg-brand-accent/10 px-4 py-3 text-sm text-brand-accent">
              <p>
                Seña: <strong>{depositUsd}</strong>
              </p>
              <p className="text-brand-accent/80">
                A cobrar por Mercado Pago: {depositArs}
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label
                  htmlFor="reserve-name"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-widest text-zinc-400"
                >
                  Nombre
                </label>
                <input
                  id="reserve-name"
                  type="text"
                  required
                  maxLength={80}
                  autoComplete="name"
                  value={customerName}
                  onChange={(event) => setCustomerName(event.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-foreground placeholder:text-zinc-500 focus:border-brand-accent focus:outline-none"
                  placeholder="Tu nombre"
                />
              </div>

              <div>
                <label
                  htmlFor="reserve-phone"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-widest text-zinc-400"
                >
                  Teléfono
                </label>
                <input
                  id="reserve-phone"
                  type="tel"
                  required
                  maxLength={40}
                  autoComplete="tel"
                  value={customerPhone}
                  onChange={(event) => setCustomerPhone(event.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-foreground placeholder:text-zinc-500 focus:border-brand-accent focus:outline-none"
                  placeholder="11 1234-5678"
                />
              </div>

              {email && (
                <p className="text-xs text-zinc-500">
                  La reserva queda asociada a {email}.
                </p>
              )}

              {error && (
                <p role="alert" className="text-sm text-red-400">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-brand-accent px-4 py-2.5 text-sm font-semibold text-brand-black transition-colors hover:bg-brand-accent-bright disabled:cursor-not-allowed disabled:opacity-70"
              >
                {submitting && (
                  <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                )}
                Ir a pagar con Mercado Pago
              </button>

              <p className="text-center text-xs text-zinc-500">
                El saldo restante se coordina por WhatsApp al confirmarse la seña.
              </p>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
