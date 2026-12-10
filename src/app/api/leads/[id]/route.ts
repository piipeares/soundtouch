import { NextRequest, NextResponse } from "next/server";
import { updateLeadStatus, LEAD_STATUSES } from "@/lib/store/leads";
import type { LeadStatus } from "@/lib/store/leads";
import { DATABASE_CONFIG_ERROR, isDatabaseConfigured } from "@/lib/store/db";
import { requireSession } from "@/lib/auth";

/**
 * PATCH /api/leads/[id] — panel admin: cambia el estado de seguimiento
 * (nuevo → contactado → cerrado).
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const unauthorized = await requireSession();
  if (unauthorized) return unauthorized;

  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: DATABASE_CONFIG_ERROR }, { status: 503 });
  }

  const { id } = await params;

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json(
      { error: "Consulta no encontrada" },
      { status: 404 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const status = (body as Record<string, unknown>)?.status;
  if (
    typeof status !== "string" ||
    !(LEAD_STATUSES as readonly string[]).includes(status)
  ) {
    return NextResponse.json(
      { error: "Estado inválido", allowed: LEAD_STATUSES },
      { status: 400 }
    );
  }

  try {
    const lead = await updateLeadStatus(id, status as LeadStatus);
    if (!lead) {
      return NextResponse.json(
        { error: "Consulta no encontrada" },
        { status: 404 }
      );
    }
    return NextResponse.json(lead);
  } catch {
    return NextResponse.json(
      { error: "No se pudo actualizar la consulta" },
      { status: 500 }
    );
  }
}
