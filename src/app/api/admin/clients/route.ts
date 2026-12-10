import { NextResponse } from "next/server";
import { listUsers } from "@/lib/store/users";
import { DATABASE_CONFIG_ERROR, isDatabaseConfigured } from "@/lib/store/db";
import { requireSession } from "@/lib/auth";

/**
 * GET /api/admin/clients — clientes registrados (sin hashes) para el panel.
 * Solo sesión admin.
 */
export async function GET() {
  const unauthorized = await requireSession();
  if (unauthorized) return unauthorized;

  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: DATABASE_CONFIG_ERROR }, { status: 503 });
  }

  try {
    return NextResponse.json(await listUsers());
  } catch {
    return NextResponse.json(
      { error: "No se pudieron leer los clientes registrados" },
      { status: 500 }
    );
  }
}
