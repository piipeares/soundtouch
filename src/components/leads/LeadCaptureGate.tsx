"use client";

import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
} from "react";
import { createPortal } from "react-dom";
import { Loader2, MessageCircle, X } from "lucide-react";
import { useAccount } from "@/context/AccountContext";

// Captura de leads ANTES de derivar a WhatsApp.
//
// En vez de tocar cada CTA (hero, cards, detalle, SoundMatch, contacto), este
// gate escucha a nivel documento los clicks sobre links `wa.me` y abre un
// formulario corto. Al enviarlo, registra el lead en /api/leads y recién ahí
// abre WhatsApp. El link "ir directo" permite saltear el formulario.
//
// El instrumento se detecta por `data-lead-instrument-*` en el anchor o, si no
// está, parseando el mensaje precargado ("instrumento: X.").

interface LeadTarget {
  href: string;
  instrumentId: string;
  instrumentName: string;
  message: string;
}

const INPUT_CLASS =
  "w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm " +
  "text-foreground placeholder:text-zinc-500 focus:border-brand-accent " +
  "focus:outline-none focus:ring-2 focus:ring-brand-accent/20";
const LABEL_CLASS =
  "mb-1.5 block text-xs font-semibold uppercase tracking-widest text-zinc-400";

function describeInstrument(anchor: HTMLAnchorElement, text: string): {
  instrumentId: string;
  instrumentName: string;
} {
  const instrumentId = anchor.dataset.leadInstrumentId ?? "";
  const fromData = anchor.dataset.leadInstrumentName ?? "";
  if (fromData) return { instrumentId, instrumentName: fromData };

  const match = /instrumento:\s*(.+?)\s*\./i.exec(text);
  return { instrumentId, instrumentName: match ? match[1] : "" };
}

export default function LeadCaptureGate() {
  const { name: accountName, email: accountEmail } = useAccount();
  const [target, setTarget] = useState<LeadTarget | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const close = useCallback(() => {
    setTarget(null);
    setError("");
    setSubmitting(false);
  }, []);

  // Intercepta los clicks en links de WhatsApp (fase de captura).
  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const element = event.target as Element | null;
      const anchor = element?.closest?.(
        'a[href*="wa.me"]'
      ) as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.dataset.leadBypass === "true") return;

      let url: URL;
      try {
        url = new URL(anchor.href);
      } catch {
        return;
      }
      if (!url.hostname || (url.hostname !== "wa.me" && !url.hostname.endsWith(".wa.me"))) {
        return;
      }

      event.preventDefault();

      const text = url.searchParams.get("text") ?? "";
      const { instrumentId, instrumentName } = describeInstrument(anchor, text);

      setName((current) => current || accountName || "");
      setEmail((current) => current || accountEmail || "");
      setPhone("");
      setMessage(text);
      setWebsite("");
      setError("");
      setSubmitting(false);
      setTarget({ href: anchor.href, instrumentId, instrumentName, message: text });
    }

    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [accountName, accountEmail]);

  // Escape para cerrar + bloqueo de scroll del body mientras está abierto.
  useEffect(() => {
    if (!target) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") close();
    }
    document.addEventListener("keydown", onKeyDown);

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [target, close]);

  async function saveLead(
    cleanName: string,
    cleanEmail: string,
    cleanPhone: string
  ): Promise<boolean> {
    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: cleanName,
          email: cleanEmail,
          phone: cleanPhone,
          message: message.trim(),
          instrumentId: target?.instrumentId ?? "",
          instrumentName: target?.instrumentName ?? "",
          source: target?.instrumentId ? "producto" : "whatsapp",
          website,
        }),
      });
      return res.ok;
    } catch (submitError) {
      console.error("[lead-capture] no se pudo registrar la consulta:", submitError);
      return false;
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!target || submitting) return;

    const cleanName = name.trim();
    const cleanEmail = email.trim();
    const cleanPhone = phone.trim();

    if (cleanName.length < 2) {
      setError("Ingresá tu nombre (2 a 80 caracteres).");
      return;
    }
    if (!cleanEmail && !cleanPhone) {
      setError("Dejá un email o un teléfono para poder responderte.");
      return;
    }

    // Reservamos la pestaña en el gesto del usuario y guardamos el lead
    // ANTES de navegar a WhatsApp. Así: si el guardado falla, el usuario
    // nunca salió del modal y puede reintentar; si sale bien, navegamos la
    // pestaña y cerramos el modal en el acto (al volver de WhatsApp ya no
    // está abierto, salvo que toque el botón de consultar de nuevo).
    const tab = window.open("", "_blank");
    if (!tab) {
      setError(
        "Tu navegador bloqueó la ventana emergente. Usá el enlace de abajo para ir directo."
      );
      setSubmitting(false);
      return;
    }
    tab.opener = null;

    setSubmitting(true);
    setError("");

    const saved = await saveLead(cleanName, cleanEmail, cleanPhone);
    if (!saved) {
      tab.close();
      setError(
        "No pudimos guardar tus datos, así que todavía no abrimos WhatsApp. Probá de nuevo."
      );
      setSubmitting(false);
      return;
    }

    tab.location.href = target.href;
    close();
  }

  if (!target) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/70 p-4 backdrop-blur-sm sm:items-center"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="lead-capture-title"
        className="w-full max-w-md rounded-2xl border border-white/10 bg-[#151517] p-6 shadow-2xl"
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2
              id="lead-capture-title"
              className="font-display text-lg font-bold text-foreground"
            >
              Antes de ir a WhatsApp
            </h2>
            <p className="mt-1 text-sm text-zinc-400">
              Dejanos tus datos para responderte mejor. Te abrimos WhatsApp al
              enviar.
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Cerrar formulario"
            className="rounded-full p-1.5 text-zinc-400 transition-colors hover:bg-white/10 hover:text-foreground"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {target.instrumentName && (
          <p className="mb-4 rounded-xl border border-brand-accent/30 bg-brand-accent/10 px-3 py-2 text-sm text-brand-accent">
            Consulta por: {target.instrumentName}
          </p>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label htmlFor="lead-name" className={LABEL_CLASS}>
              Nombre
            </label>
            <input
              id="lead-name"
              type="text"
              required
              maxLength={80}
              autoComplete="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className={INPUT_CLASS}
              placeholder="Tu nombre"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="lead-email" className={LABEL_CLASS}>
                Email
              </label>
              <input
                id="lead-email"
                type="email"
                maxLength={160}
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className={INPUT_CLASS}
                placeholder="vos@email.com"
              />
            </div>
            <div>
              <label htmlFor="lead-phone" className={LABEL_CLASS}>
                Teléfono
              </label>
              <input
                id="lead-phone"
                type="tel"
                maxLength={40}
                autoComplete="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                className={INPUT_CLASS}
                placeholder="11 1234-5678"
              />
            </div>
          </div>

          <div>
            <label htmlFor="lead-message" className={LABEL_CLASS}>
              Mensaje
            </label>
            <textarea
              id="lead-message"
              rows={3}
              maxLength={2000}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              className={`${INPUT_CLASS} resize-none`}
            />
          </div>

          {/* Honeypot: invisible para humanos, los bots lo completan. */}
          <div className="hidden" aria-hidden="true">
            <label htmlFor="lead-website">No completar</label>
            <input
              id="lead-website"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={website}
              onChange={(event) => setWebsite(event.target.value)}
            />
          </div>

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
            {submitting ? (
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            ) : (
              <MessageCircle size={16} aria-hidden="true" />
            )}
            Enviar y abrir WhatsApp
          </button>

          <a
            href={target.href}
            target="_blank"
            rel="noopener noreferrer"
            data-lead-bypass="true"
            onClick={() => {
              // Salida directa (p. ej. popup bloqueado): si el usuario
              // completó datos, intentamos guardarlos igual sin impedir
              // que WhatsApp se abra. El modal se cierra en todos los casos.
              if (name.trim().length >= 2 && (email.trim() || phone.trim())) {
                void saveLead(name.trim(), email.trim(), phone.trim());
              }
              close();
            }}
            className="block w-full rounded-full border border-white/10 px-4 py-2.5 text-center text-sm font-medium text-zinc-300 transition-colors hover:border-white/25 hover:text-foreground"
          >
            Ir directo sin dejar datos
          </a>
        </form>
      </div>
    </div>,
    document.body
  );
}
