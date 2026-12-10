import { NextRequest, NextResponse } from "next/server";
import { createLead, listLeads } from "@/lib/store/leads";
import { DATABASE_CONFIG_ERROR, isDatabaseConfigured } from "@/lib/store/db";
import { requireSession } from "@/lib/auth";
import { notifyNewLead } from "@/lib/notifications";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^[+\d\s().-]{6,40}$/;

// Rate limit best-effort en memoria (por instancia). No es una barrera
// distribuida: frena floods simples de un mismo proceso. El honeypot
// (`website`) cubre el caso típico de bots que rellenan todos los campos.
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX = 5;
const hits = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter(
    (timestamp) => now - timestamp < RATE_LIMIT_WINDOW_MS
  );
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear(); // techo de memoria en procesos largos
  return recent.length > RATE_LIMIT_MAX;
}

function clientIp(request: NextRequest): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown"
  );
}

/**
 * POST /api/leads — registra una consulta ANTES de derivar a WhatsApp.
 * Público (no requiere sesión): el interesado puede no tener cuenta.
 * 201 con { ok: true } también para el honeypot, para no dar feedback al bot.
 */
export async function POST(request: NextRequest) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: DATABASE_CONFIG_ERROR }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const b = (body ?? {}) as Record<string, unknown>;

  // Honeypot: campo oculto que un humano nunca completa.
  if (typeof b.website === "string" && b.website.trim() !== "") {
    return NextResponse.json({ ok: true }, { status: 201 });
  }

  if (isRateLimited(clientIp(request))) {
    return NextResponse.json(
      { error: "Demasiadas consultas seguidas. Probá en unos minutos." },
      { status: 429 }
    );
  }

  const name = typeof b.name === "string" ? b.name.trim() : "";
  const email = typeof b.email === "string" ? b.email.trim() : "";
  const phone = typeof b.phone === "string" ? b.phone.trim() : "";
  const message = typeof b.message === "string" ? b.message.trim() : "";

  if (name.length < 2 || name.length > 80) {
    return NextResponse.json(
      { error: "Ingresá tu nombre (2 a 80 caracteres)." },
      { status: 400 }
    );
  }
  if (email && !EMAIL_RE.test(email)) {
    return NextResponse.json(
      { error: "El email no parece válido." },
      { status: 400 }
    );
  }
  if (phone && !PHONE_RE.test(phone)) {
    return NextResponse.json(
      { error: "El teléfono no parece válido." },
      { status: 400 }
    );
  }
  if (!email && !phone) {
    return NextResponse.json(
      { error: "Dejá un email o un teléfono para poder responderte." },
      { status: 400 }
    );
  }

  try {
    const lead = await createLead({
      name,
      email,
      phone,
      message,
      instrumentId:
        typeof b.instrumentId === "string" ? b.instrumentId : undefined,
      instrumentName:
        typeof b.instrumentName === "string" ? b.instrumentName : undefined,
      source: typeof b.source === "string" ? b.source : "whatsapp",
    });

    // El email es best-effort: nunca bloquea ni rompe el registro del lead.
    await notifyNewLead(lead);

    return NextResponse.json({ ok: true, id: lead.id }, { status: 201 });
  } catch (error) {
    console.error("[leads] POST falló:", error);
    return NextResponse.json(
      { error: "No se pudo registrar la consulta" },
      { status: 500 }
    );
  }
}

/** GET /api/leads — panel admin: consultas más recientes primero. */
export async function GET() {
  const unauthorized = await requireSession();
  if (unauthorized) return unauthorized;

  if (!isDatabaseConfigured()) {
    return NextResponse.json({ error: DATABASE_CONFIG_ERROR }, { status: 503 });
  }

  try {
    return NextResponse.json(await listLeads());
  } catch {
    return NextResponse.json(
      { error: "No se pudieron leer las consultas" },
      { status: 500 }
    );
  }
}
