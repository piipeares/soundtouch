import { NextRequest, NextResponse } from "next/server";
import {
  getPayment,
  isMercadoPagoConfigured,
  mapPaymentStatus,
  readWebhookSecret,
  verifyWebhookSignature,
} from "@/lib/mercadopago";
import {
  getReservationById,
  updateReservationPayment,
} from "@/lib/store/reservations";
import { isDatabaseConfigured } from "@/lib/store/db";
import { notifyReservationStatus } from "@/lib/notifications";

/**
 * POST /api/webhooks/mercadopago — notificaciones de pago de Checkout Pro.
 *
 * Nunca se confía en el payload: se valida la firma (si hay secret) y se
 * re-consulta el pago real a la API. La correlación con la reserva es
 * `external_reference` (id de la reserva). Es idempotente: si el estado no
 * cambió, no re-notifica.
 */
export async function POST(request: NextRequest) {
  if (!isMercadoPagoConfigured() || !isDatabaseConfigured()) {
    return NextResponse.json({ ok: false }, { status: 503 });
  }

  // Fail-closed: con cobros habilitados, aceptar webhooks sin secret en
  // producción deja el endpoint abierto a cualquiera. En dev se permite para
  // poder probar el flujo localmente.
  if (!readWebhookSecret() && process.env.NODE_ENV === "production") {
    console.error(
      "[webhooks/mercadopago] MP_WEBHOOK_SECRET no configurado en producción; rechazando"
    );
    return NextResponse.json(
      { error: "Webhook sin secret configurado" },
      { status: 503 }
    );
  }

  const url = new URL(request.url);

  let body: Record<string, unknown> | null = null;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    body = null;
  }

  const data = (body?.data ?? null) as Record<string, unknown> | null;
  const type =
    (typeof body?.type === "string" ? body.type : null) ??
    url.searchParams.get("type") ??
    url.searchParams.get("topic");
  const dataId = String(
    (data?.id as string | number | undefined) ??
      url.searchParams.get("data.id") ??
      url.searchParams.get("id") ??
      ""
  );

  // Solo procesamos pagos; otras notificaciones se aceptan y se ignoran.
  if (type !== "payment" || !dataId) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const signatureValid = verifyWebhookSignature({
    xSignature: request.headers.get("x-signature"),
    xRequestId: request.headers.get("x-request-id"),
    dataId,
  });

  if (!signatureValid) {
    return NextResponse.json({ error: "Firma inválida" }, { status: 401 });
  }

  try {
    const payment = await getPayment(dataId);
    if (!payment.externalReference) {
      return NextResponse.json({ ok: true, ignored: true });
    }

    const reservation = await getReservationById(payment.externalReference);
    if (!reservation) {
      return NextResponse.json({ ok: true, ignored: true });
    }

    // Defense-in-depth: el pago debe coincidir en monto y moneda con la seña
    // creada. Si no, se registra y se ignora (no se aprueba nada).
    if (payment.transactionAmount !== null) {
      const amountMatches =
        Math.abs(payment.transactionAmount - reservation.amount) < 0.01;
      const currencyMatches =
        !payment.currencyId || payment.currencyId === reservation.currency;

      if (!amountMatches || !currencyMatches) {
        console.error(
          "[webhooks/mercadopago] pago no coincide con la reserva:",
          `payment=${payment.transactionAmount} ${payment.currencyId}`,
          `reservation=${reservation.amount} ${reservation.currency}`
        );
        return NextResponse.json({ ok: true, ignored: "amount_mismatch" });
      }
    }

    const status = mapPaymentStatus(payment.status);

    // Idempotencia: mismo estado final y mismo pago → nada que hacer.
    if (
      reservation.status === status &&
      reservation.mpPaymentId === payment.id
    ) {
      return NextResponse.json({ ok: true, unchanged: true });
    }

    const updated = await updateReservationPayment(reservation.id, {
      status,
      paymentId: payment.id,
    });

    if (updated) await notifyReservationStatus(updated);

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[webhooks/mercadopago] falló:", error);
    // 500 para que Mercado Pago reintente la notificación.
    return NextResponse.json({ error: "No se pudo procesar el pago" }, { status: 500 });
  }
}
