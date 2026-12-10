import { NextResponse } from "next/server";
import { listReservations } from "@/lib/store/reservations";
import { DATABASE_CONFIG_ERROR, isDatabaseConfigured } from "@/lib/store/db";
import { requireSession } from "@/lib/auth";

/**
 * GET /api/reservations — panel admin: todas las reservas/señas.
 * El flujo de creación pasa por /api/checkout (Fase Mercado Pago).
 */
export async function GET() {
  const unauthorized = await requireSession();
  if (unauthorized) return unauthorized;

  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: DATABASE_CONFIG_ERROR }, { status: 503 });
  }

  try {
    return NextResponse.json(await listReservations());
  } catch {
    return NextResponse.json(
      { error: "No se pudieron leer las reservas" },
      { status: 500 }
    );
  }
}
