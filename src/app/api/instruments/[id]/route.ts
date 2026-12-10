import { NextRequest, NextResponse } from "next/server";
import {
  getInstrumentById,
  updateInstrument,
  deleteInstrument,
} from "@/lib/store/instruments";
import { DATABASE_CONFIG_ERROR, isDatabaseConfigured } from "@/lib/store/db";
import { validateInstrument } from "@/lib/catalog";
import { requireSession } from "@/lib/auth";

/**
 * GET /api/instruments/[id] — un instrumento por id; 404 si no existe.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    const instrument = await getInstrumentById(id);
    if (!instrument) {
      return NextResponse.json(
        { error: "Instrumento no encontrado" },
        { status: 404 }
      );
    }
    return NextResponse.json(instrument);
  } catch {
    return NextResponse.json(
      { error: "Error al leer el catálogo" },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/instruments/[id] — edita un instrumento existente (NUNCA crea
 * duplicados: si el id no existe → 404). Valida el payload → 400 si no
 * cumple; persiste en Supabase y revalida "/" + "/producto/[id]".
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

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
    const instrument = { ...result.instrument, id };
    const saved = await updateInstrument(id, instrument);
    if (!saved) {
      return NextResponse.json(
        { error: "Instrumento no encontrado" },
        { status: 404 }
      );
    }
    return NextResponse.json(saved);
  } catch (error) {
    console.error("[instruments] PUT falló:", error);
    return NextResponse.json(
      { error: "Error al actualizar el instrumento" },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/instruments/[id] — elimina un instrumento; 404 si no existe.
 * Persiste en Supabase y revalida "/" + "/producto/[id]".
 */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  // Mutación: requiere sesión admin válida (401 sin cookie).
  const unauthorized = await requireSession();
  if (unauthorized) return unauthorized;

  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: DATABASE_CONFIG_ERROR }, { status: 503 });
  }

  try {
    const deleted = await deleteInstrument(id);
    if (!deleted) {
      return NextResponse.json(
        { error: "Instrumento no encontrado" },
        { status: 404 }
      );
    }
    return NextResponse.json({ success: true, id });
  } catch (error) {
    console.error("[instruments] DELETE falló:", error);
    return NextResponse.json(
      { error: "Error al eliminar el instrumento" },
      { status: 500 }
    );
  }
}
