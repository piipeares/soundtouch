import { getDb } from "@/lib/store/db";

// Store de leads (consultas) sobre Supabase (tabla public.leads).
//
// Un lead se registra antes de derivar al interesado a WhatsApp: así el panel
// admin conserva el contacto aunque la conversación siga en el teléfono.
// La escritura es pública (ruta POST /api/leads); la lectura es solo admin.

export type LeadStatus = "nuevo" | "contactado" | "cerrado";

export const LEAD_STATUSES: readonly LeadStatus[] = [
  "nuevo",
  "contactado",
  "cerrado",
];

export interface Lead {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  instrumentId: string | null;
  instrumentName: string | null;
  message: string | null;
  source: string;
  status: LeadStatus;
  createdAt: number;
}

export interface CreateLeadInput {
  name: string;
  email?: string | null;
  phone?: string | null;
  instrumentId?: string | null;
  instrumentName?: string | null;
  message?: string | null;
  source?: string;
}

interface LeadRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  instrument_id: string | null;
  instrument_name: string | null;
  message: string | null;
  source: string;
  status: string;
  created_at: string;
}

const LEAD_COLUMNS =
  "id,name,email,phone,instrument_id,instrument_name,message,source,status,created_at";

function normalizeStatus(value: string): LeadStatus {
  return (LEAD_STATUSES as readonly string[]).includes(value)
    ? (value as LeadStatus)
    : "nuevo";
}

function mapLead(row: LeadRow): Lead {
  const createdAt = Date.parse(row.created_at);
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    instrumentId: row.instrument_id,
    instrumentName: row.instrument_name,
    message: row.message,
    source: row.source,
    status: normalizeStatus(row.status),
    createdAt: Number.isNaN(createdAt) ? Date.now() : createdAt,
  };
}

/** Recorta y limita un campo opcional; string vacío → null. */
function clean(value: string | null | undefined, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().slice(0, max);
  return trimmed.length > 0 ? trimmed : null;
}

/** Inserta un lead ya saneado. `name` es obligatorio (validado en la ruta). */
export async function createLead(input: CreateLeadInput): Promise<Lead> {
  const { data, error } = await getDb()
    .from("leads")
    .insert({
      name: clean(input.name, 80) ?? "Sin nombre",
      email: clean(input.email, 160),
      phone: clean(input.phone, 40),
      instrument_id: clean(input.instrumentId, 80),
      instrument_name: clean(input.instrumentName, 160),
      message: clean(input.message, 2000),
      source: clean(input.source, 40) ?? "whatsapp",
    })
    .select(LEAD_COLUMNS)
    .single();

  if (error) {
    console.error("[leads] createLead falló:", error);
    throw new Error("No se pudo guardar la consulta");
  }
  return mapLead(data as LeadRow);
}

/** Lista las consultas más recientes primero (máx. `limit`, tope 500). */
export async function listLeads(limit = 200): Promise<Lead[]> {
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 500);
  const { data, error } = await getDb()
    .from("leads")
    .select(LEAD_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(safeLimit);

  if (error) {
    console.error("[leads] listLeads falló:", error);
    throw new Error("No se pudieron leer las consultas");
  }
  return (data as LeadRow[]).map(mapLead);
}

/** Actualiza el estado de seguimiento de un lead. Null si el id no existe. */
export async function updateLeadStatus(
  id: string,
  status: LeadStatus
): Promise<Lead | null> {
  const { data, error } = await getDb()
    .from("leads")
    .update({ status })
    .eq("id", id)
    .select(LEAD_COLUMNS)
    .maybeSingle();

  if (error) {
    console.error("[leads] updateLeadStatus falló:", error);
    throw new Error("No se pudo actualizar la consulta");
  }
  return data ? mapLead(data as LeadRow) : null;
}
