import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { readInstruments, createInstrument } from "@/lib/store/instruments";
import { DATABASE_CONFIG_ERROR, isDatabaseConfigured } from "@/lib/store/db";
import { validateInstrument } from "@/lib/catalog";
import { requireSession } from "@/lib/auth";

/**
 * GET /api/instruments — lista el catálogo desde Supabase
 * (siembra automática la tabla si está vacía).
 */
export async function GET() {
  try {
    return NextResponse.json(await readInstruments());
  } catch {
    return NextResponse.json(
      { error: "Error al leer el catálogo" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/instruments — crea un instrumento.
 * Valida el payload (brand/model/price obligatorios, price > 0,
 * offerPrice < price, category válida) → 400 si no cumple.
 * Genera id único, persiste en Supabase y revalida "/" y "/producto/[id]".
 */
export async function POST(request: NextRequest) {
  // Mutación: requiere sesión admin válida (401 sin cookie).
  const unauthorized = await requireSession();
  if (unauthorized) return unauthorized;

  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: DATABASE_CONFIG_ERROR }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "JSON inválido en el body" },
      { status: 400 }
    );
  }

  const result = validateInstrument(body);
  if (!result.ok) {
    return NextResponse.json(
      { error: "Datos inválidos", fields: result.errors },
      { status: 400 }
    );
  }

  try {
    const instrument = { ...result.instrument, id: randomUUID() };
    const saved = await createInstrument(instrument);
    return NextResponse.json(saved, { status: 201 });
  } catch (error) {
    console.error("[instruments] POST falló:", error);
    return NextResponse.json(
      { error: "Error al guardar el instrumento" },
      { status: 500 }
    );
  }
}
