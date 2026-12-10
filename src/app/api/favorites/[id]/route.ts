import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCustomerSession } from "@/lib/auth";
import { removeFavorite } from "@/lib/store/favorites";
import {
  DATABASE_CONFIG_ERROR,
  isDatabaseConfigured,
} from "@/lib/store/db";

export async function DELETE(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await getCustomerSession();
  if (!session || session.role !== "customer") {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: DATABASE_CONFIG_ERROR }, { status: 503 });
  }

  const { id } = await ctx.params;
  const clean = id.trim();
  if (clean === "") {
    return NextResponse.json({ error: "id inválido" }, { status: 400 });
  }

  try {
    const favorites = await removeFavorite(session.email, clean);
    revalidatePath("/favoritos");
    revalidatePath("/");

    return NextResponse.json({ ok: true, favorites });
  } catch (error) {
    console.error("[favorites] DELETE falló:", error);
    return NextResponse.json(
      { error: "No se pudo quitar el favorito" },
      { status: 500 }
    );
  }
}