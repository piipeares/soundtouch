import { getDb } from "@/lib/store/db";

// Store de reservas / señas sobre Supabase (tabla public.reservations).
//
// Ciclo de vida del estado:
//   pending   → se creó la preferencia de pago, todavía no hay pago aprobado
//   approved  → Mercado Pago confirmó el pago de la seña
//   rejected  → el pago fue rechazado
//   expired   → la preferencia venció sin pago
//   cancelled → cancelada por el cliente o el negocio
//
// La fila se crea ANTES de redirigir al checkout (guardamos la seña esperada)
// y el webhook la actualiza. `mp_preference_id` es la clave de correlación.

export type ReservationStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "expired"
  | "cancelled";

export const RESERVATION_STATUSES: readonly ReservationStatus[] = [
  "pending",
  "approved",
  "rejected",
  "expired",
  "cancelled",
];

export interface Reservation {
  id: string;
  instrumentId: string;
  instrumentName: string;
  userEmail: string | null;
  customerName: string | null;
  customerPhone: string | null;
  amount: number;
  currency: string;
  depositPercent: number | null;
  status: ReservationStatus;
  mpPreferenceId: string | null;
  mpPaymentId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface CreateReservationInput {
  instrumentId: string;
  instrumentName: string;
  userEmail?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  amount: number;
  currency?: string;
  depositPercent?: number | null;
  status?: ReservationStatus;
  mpPreferenceId?: string | null;
  mpPaymentId?: string | null;
}

interface ReservationRow {
  id: string;
  instrument_id: string;
  instrument_name: string;
  user_email: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  amount: number | string;
  currency: string;
  deposit_percent: number | string | null;
  status: string;
  mp_preference_id: string | null;
  mp_payment_id: string | null;
  created_at: string;
  updated_at: string;
}

const RESERVATION_COLUMNS =
  "id,instrument_id,instrument_name,user_email,customer_name,customer_phone,amount,currency,deposit_percent,status,mp_preference_id,mp_payment_id,created_at,updated_at";

function normalizeStatus(value: string): ReservationStatus {
  return (RESERVATION_STATUSES as readonly string[]).includes(value)
    ? (value as ReservationStatus)
    : "pending";
}

function toNumber(value: number | string | null, fallback = 0): number {
  if (value === null) return fallback;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function mapReservation(row: ReservationRow): Reservation {
  const createdAt = Date.parse(row.created_at);
  const updatedAt = Date.parse(row.updated_at);
  return {
    id: row.id,
    instrumentId: row.instrument_id,
    instrumentName: row.instrument_name,
    userEmail: row.user_email,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    amount: toNumber(row.amount),
    currency: row.currency,
    depositPercent:
      row.deposit_percent === null ? null : toNumber(row.deposit_percent),
    status: normalizeStatus(row.status),
    mpPreferenceId: row.mp_preference_id,
    mpPaymentId: row.mp_payment_id,
    createdAt: Number.isNaN(createdAt) ? Date.now() : createdAt,
    updatedAt: Number.isNaN(updatedAt) ? Date.now() : updatedAt,
  };
}

function clean(value: string | null | undefined, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().slice(0, max);
  return trimmed.length > 0 ? trimmed : null;
}

function logDbError(operation: string, error: unknown): void {
  console.error(`[reservations] ${operation} falló:`, error);
}

/** Crea una reserva (estado inicial pending). */
export async function createReservation(
  input: CreateReservationInput
): Promise<Reservation> {
  const { data, error } = await getDb()
    .from("reservations")
    .insert({
      instrument_id: input.instrumentId,
      instrument_name: clean(input.instrumentName, 160) ?? input.instrumentId,
      user_email: clean(input.userEmail, 160),
      customer_name: clean(input.customerName, 80),
      customer_phone: clean(input.customerPhone, 40),
      amount: input.amount,
      currency: clean(input.currency, 3) ?? "ARS",
      deposit_percent: input.depositPercent ?? null,
      status: input.status ?? "pending",
      mp_preference_id: clean(input.mpPreferenceId, 120),
      mp_payment_id: clean(input.mpPaymentId, 120),
    })
    .select(RESERVATION_COLUMNS)
    .single();

  if (error) {
    logDbError("createReservation", error);
    throw new Error("No se pudo crear la reserva");
  }
  return mapReservation(data as ReservationRow);
}

/** Lista todas las reservas (más recientes primero) — panel admin. */
export async function listReservations(limit = 200): Promise<Reservation[]> {
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 500);
  const { data, error } = await getDb()
    .from("reservations")
    .select(RESERVATION_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(safeLimit);

  if (error) {
    logDbError("listReservations", error);
    throw new Error("No se pudieron leer las reservas");
  }
  return (data as ReservationRow[]).map(mapReservation);
}

/** Reservas de un cliente (perfil del usuario). */
export async function listReservationsByEmail(
  email: string
): Promise<Reservation[]> {
  const normalized = email.trim().toLowerCase();
  const { data, error } = await getDb()
    .from("reservations")
    .select(RESERVATION_COLUMNS)
    .eq("user_email", normalized)
    .order("created_at", { ascending: false });

  if (error) {
    logDbError("listReservationsByEmail", error);
    throw new Error("No se pudieron leer tus reservas");
  }
  return (data as ReservationRow[]).map(mapReservation);
}

/** Busca por preferencia de Mercado Pago (correlación del webhook). */
export async function getReservationByPreferenceId(
  preferenceId: string
): Promise<Reservation | null> {
  const { data, error } = await getDb()
    .from("reservations")
    .select(RESERVATION_COLUMNS)
    .eq("mp_preference_id", preferenceId)
    .maybeSingle();

  if (error) {
    logDbError("getReservationByPreferenceId", error);
    throw new Error("No se pudo leer la reserva");
  }
  return data ? mapReservation(data as ReservationRow) : null;
}

/** Busca una reserva por id (correlación por external_reference). */
export async function getReservationById(
  id: string
): Promise<Reservation | null> {
  const { data, error } = await getDb()
    .from("reservations")
    .select(RESERVATION_COLUMNS)
    .eq("id", id)
    .maybeSingle();

  if (error) {
    logDbError("getReservationById", error);
    throw new Error("No se pudo leer la reserva");
  }
  return data ? mapReservation(data as ReservationRow) : null;
}

/** Actualiza estado y/o ids de pago. Null si el id no existe. */
export async function updateReservationPayment(
  id: string,
  patch: {
    status?: ReservationStatus;
    paymentId?: string | null;
    preferenceId?: string | null;
  }
): Promise<Reservation | null> {
  const payload: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (patch.status) payload.status = patch.status;
  if (patch.paymentId !== undefined) payload.mp_payment_id = patch.paymentId;
  if (patch.preferenceId !== undefined) {
    payload.mp_preference_id = patch.preferenceId;
  }

  const { data, error } = await getDb()
    .from("reservations")
    .update(payload)
    .eq("id", id)
    .select(RESERVATION_COLUMNS)
    .maybeSingle();

  if (error) {
    logDbError("updateReservationPayment", error);
    throw new Error("No se pudo actualizar la reserva");
  }
  return data ? mapReservation(data as ReservationRow) : null;
}
