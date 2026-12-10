import { NextRequest, NextResponse } from "next/server";
import { getCustomerSession, requireCustomerSession } from "@/lib/auth";
import { DATABASE_CONFIG_ERROR, isDatabaseConfigured } from "@/lib/store/db";
import { getInstrumentById } from "@/lib/store/instruments";
import {
  createReservation,
  updateReservationPayment,
} from "@/lib/store/reservations";
import {
  createPreference,
  isMercadoPagoConfigured,
  readDepositPercent,
  readSiteUrl,
} from "@/lib/mercadopago";
import { notifyReservationCreated } from "@/lib/notifications";
import { business } from "@/config/business";

/**
 * POST /api/checkout — inicia la Reserva Flex (seña) de un instrumento.
 *
 * Body: { instrumentId, customerName?, customerPhone? }
 * Requiere sesión customer (el email de la sesión queda asociado a la reserva).
 *
 * Flujo: calcula la seña (precio USD × % seña × tipo de cambio), crea la fila
 * pending, crea la preferencia de Checkout Pro y devuelve `initPoint` para que
 * el cliente sea redirigido a pagar. El webhook confirma el pago después.
 */
export async function POST(request: NextRequest) {
  const unauthorized = await requireCustomerSession();
  if (unauthorized) return unauthorized;

  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: DATABASE_CONFIG_ERROR }, { status: 503 });
  }

  if (!isMercadoPagoConfigured()) {
    return NextResponse.json(
      {
        error:
          "Mercado Pago no está configurado todavía. Escribinos por WhatsApp para reservar.",
      },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const b = (body ?? {}) as Record<string, unknown>;
  const instrumentId =
    typeof b.instrumentId === "string" ? b.instrumentId.trim() : "";
  if (!instrumentId) {
    return NextResponse.json(
      { error: "instrumentId es obligatorio" },
      { status: 400 }
    );
  }

  const instrument = await getInstrumentById(instrumentId);
  if (!instrument) {
    return NextResponse.json(
      { error: "Instrumento no encontrado" },
      { status: 404 }
    );
  }

  const depositPercent = readDepositPercent();
  const priceUsd = instrument.offerPrice ?? instrument.price;
  const amountArs = Math.max(
    1,
    Math.round(priceUsd * business.exchangeRate * (depositPercent / 100))
  );

  const session = await getCustomerSession();

  let reservation;
  try {
    reservation = await createReservation({
      instrumentId: instrument.id,
      instrumentName: instrument.name,
      userEmail: session?.email ?? null,
      customerName:
        typeof b.customerName === "string" ? b.customerName.trim() : null,
      customerPhone:
        typeof b.customerPhone === "string" ? b.customerPhone.trim() : null,
      amount: amountArs,
      currency: "ARS",
      depositPercent,
      status: "pending",
    });
  } catch (error) {
    console.error("[checkout] no se pudo crear la reserva:", error);
    return NextResponse.json(
      { error: "No se pudo iniciar la reserva" },
      { status: 500 }
    );
  }

  try {
    const preference = await createPreference({
      reservationId: reservation.id,
      title: instrument.name,
      amountArs,
      payerEmail: session?.email ?? null,
      siteUrl: readSiteUrl(),
    });

    await updateReservationPayment(reservation.id, {
      preferenceId: preference.id,
    });
    await notifyReservationCreated(reservation);

    return NextResponse.json({
      reservationId: reservation.id,
      initPoint: preference.initPoint,
      amountArs,
      depositPercent,
    });
  } catch (error) {
    console.error("[checkout] no se pudo crear la preferencia:", error);
    // La reserva queda trazable como cancelada (no bloquea el catálogo).
    await updateReservationPayment(reservation.id, {
      status: "cancelled",
    }).catch(() => undefined);

    return NextResponse.json(
      { error: "Mercado Pago no respondió. Intentá de nuevo en un momento." },
      { status: 502 }
    );
  }
}
