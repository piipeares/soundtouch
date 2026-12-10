import type { Lead } from "@/lib/store/leads";
import type { Reservation } from "@/lib/store/reservations";

// Notificaciones por email (Resend) — 100% opcionales.
//
// Sin RESEND_API_KEY y EMAIL_FROM configurados, cada función es un no-op
// silencioso: el sitio funciona igual y nunca falla por emails. Cuando se
// cargan las variables, se envían avisos al admin y al cliente.
//
// NUNCA lanza: cualquier error de red/proveedor se loguea y se devuelve false,
// así una caída del email no rompe un registro, una consulta o un pago.

const RESEND_ENDPOINT = "https://api.resend.com/emails";

function resendKey(): string | null {
  const value = process.env.RESEND_API_KEY?.trim();
  return value ? value : null;
}

function fromAddress(): string | null {
  const value = process.env.EMAIL_FROM?.trim();
  return value ? value : null;
}

/** Buzón del negocio que recibe los avisos internos. */
function adminAddress(): string | null {
  const value =
    process.env.ADMIN_NOTIFICATION_EMAIL?.trim() ||
    process.env.ADMIN_EMAIL?.trim();
  return value ? value : null;
}

/** ¿Hay proveedor de email listo para enviar? */
export function isEmailConfigured(): boolean {
  return Boolean(resendKey() && fromAddress());
}

function escapeHtml(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function sendEmail(
  to: string | string[],
  subject: string,
  html: string
): Promise<boolean> {
  const key = resendKey();
  const from = fromAddress();
  if (!key || !from) return false;

  try {
    const res = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        // Resend rechaza (403) requests sin User-Agent.
        "User-Agent": "SoundTouch/1.0",
      },
      body: JSON.stringify({
        from,
        to: Array.isArray(to) ? to : [to],
        subject,
        html,
      }),
      // Timeout duro: un proveedor colgado no debe colgar el request.
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.error("[notifications] Resend respondió", res.status, detail);
      return false;
    }
    return true;
  } catch (error) {
    console.error("[notifications] envío falló:", error);
    return false;
  }
}

function wrap(title: string, body: string): string {
  return [
    '<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#0b0b0c;color:#f4f4f5;padding:32px">',
    '<div style="max-width:560px;margin:0 auto;background:#151517;border:1px solid #2a2a2e;border-radius:16px;padding:28px">',
    `<h1 style="margin:0 0 16px;font-size:20px;color:#f5b301">${escapeHtml(title)}</h1>`,
    body,
    '<p style="margin:24px 0 0;font-size:12px;color:#71717a">SoundTouch Instrumentos</p>',
    "</div></div>",
  ].join("");
}

function row(label: string, value: string | null): string {
  if (!value) return "";
  return `<p style="margin:4px 0;font-size:14px"><strong>${escapeHtml(
    label
  )}:</strong> ${escapeHtml(value)}</p>`;
}

// ---------------------------------------------------------------------------
// Consultas
// ---------------------------------------------------------------------------

/**
 * Avisa al admin de una consulta nueva.
 *
 * NO se manda auto-respuesta al email del lead: es un endpoint público y
 * permitiría usar el formulario para mandar mails a direcciones arbitrarias
 * (email bombing / daño de reputación del dominio).
 */
export async function notifyNewLead(lead: Lead): Promise<void> {
  if (!isEmailConfigured()) return;

  const admin = adminAddress();
  if (!admin) return;

  await sendEmail(
    admin,
    `Nueva consulta: ${lead.name}`,
    wrap(
      "Nueva consulta recibida",
      [
        row("Nombre", lead.name),
        row("Email", lead.email),
        row("Teléfono", lead.phone),
        row("Instrumento", lead.instrumentName),
        row("Mensaje", lead.message),
      ].join("")
    )
  );
}

// ---------------------------------------------------------------------------
// Registros
// ---------------------------------------------------------------------------

/** Bienvenida al cliente nuevo + aviso al admin. */
export async function notifyNewUser(
  email: string,
  name: string | null
): Promise<void> {
  if (!isEmailConfigured()) return;

  await sendEmail(
    email,
    "Bienvenido a SoundTouch",
    wrap(
      "Tu cuenta está lista",
      '<p style="font-size:14px;line-height:1.6">Ya podés guardar tus instrumentos favoritos y ver tus reservas desde tu perfil.</p>'
    )
  );

  const admin = adminAddress();
  if (admin) {
    await sendEmail(
      admin,
      "Nuevo cliente registrado",
      wrap(
        "Nuevo cliente registrado",
        [row("Email", email), row("Nombre", name)].join("")
      )
    );
  }
}

// ---------------------------------------------------------------------------
// Reservas
// ---------------------------------------------------------------------------

const STATUS_LABELS: Record<Reservation["status"], string> = {
  pending: "pendiente de pago",
  approved: "seña aprobada",
  rejected: "pago rechazado",
  expired: "reserva vencida",
  cancelled: "reserva cancelada",
};

function reservationBody(reservation: Reservation): string {
  return [
    row("Instrumento", reservation.instrumentName),
    row("Monto", `${reservation.currency} ${reservation.amount}`),
    row("Estado", STATUS_LABELS[reservation.status]),
    row("Cliente", reservation.customerName),
    row("Teléfono", reservation.customerPhone),
  ].join("");
}

/** Avisa al admin cuando se crea una reserva. */
export async function notifyReservationCreated(
  reservation: Reservation
): Promise<void> {
  if (!isEmailConfigured()) return;
  const admin = adminAddress();
  if (!admin) return;

  await sendEmail(
    admin,
    `Nueva reserva: ${reservation.instrumentName}`,
    wrap("Nueva reserva iniciada", reservationBody(reservation))
  );
}

/** Avisa al cliente cuando cambia el estado de su reserva. */
export async function notifyReservationStatus(
  reservation: Reservation
): Promise<void> {
  if (!isEmailConfigured()) return;
  if (!reservation.userEmail) return;

  await sendEmail(
    reservation.userEmail,
    `Tu reserva está ${STATUS_LABELS[reservation.status]}`,
    wrap(
      `Reserva ${STATUS_LABELS[reservation.status]}`,
      reservationBody(reservation)
    )
  );
}
