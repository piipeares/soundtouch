import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCustomerSession } from "@/lib/auth";
import { getFavorites, toggleFavorite } from "@/lib/store/favorites";
import { readInstruments } from "@/lib/store/instruments";
import {
  DATABASE_CONFIG_ERROR,
  isDatabaseConfigured,
} from "@/lib/store/db";

export async function GET() {
  const session = await getCustomerSession();
  if (!session || session.role !== "customer") {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: DATABASE_CONFIG_ERROR }, { status: 503 });
  }
  try {
    const favorites = await getFavorites(session.email);
    return NextResponse.json({ favorites });
  } catch (error) {
    console.error("[favorites] GET falló:", error);
    return NextResponse.json(
      { error: "No se pudieron leer los favoritos" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const session = await getCustomerSession();
  if (!session || session.role !== "customer") {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: DATABASE_CONFIG_ERROR }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const b = body as Record<string, unknown>;
  const instrumentId = b.instrumentId;
  if (typeof instrumentId !== "string" || instrumentId.trim() === "") {
    return NextResponse.json(
      { error: "instrumentId requerido" },
      { status: 400 }
    );
  }

  const id = instrumentId.trim();
  const exists = readInstruments().some((i) => i.id === id);
  if (!exists) {
    return NextResponse.json(
      { error: "Instrumento no encontrado" },
      { status: 404 }
    );
  }

  try {
    const favorites = await toggleFavorite(session.email, id);
    revalidatePath("/favoritos");
    revalidatePath("/");

    const favorited = favorites.includes(id);
    return NextResponse.json({
      favorited,
      favorites,
    });
  } catch (error) {
    console.error("[favorites] POST falló:", error);
    return NextResponse.json(
      { error: "No se pudo guardar el favorito" },
      { status: 500 }
    );
  }
}