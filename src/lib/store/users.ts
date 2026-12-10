import { hashPassword } from "@/lib/auth";
import { getDb } from "@/lib/store/db";

// Store de usuarios sobre Supabase (Postgres).
//
// Antes este store escribía `data/users.json` con node:fs. Eso nunca podía
// funcionar en Vercel: el filesystem de las functions es read-only (salvo
// /tmp) y `data/` está gitignored, así que el primer registro/login moría con
// EROFS. Ahora la persistencia es real y multi-instancia.
//
// Shape de la tabla public.users (ver supabase/schema.sql):
//   id uuid PK, email text UNIQUE, password_hash text, name text,
//   created_at timestamptz, updated_at timestamptz
//
// El passwordHash es un string PHC autodescriptivo scrypt con salt embebido
// (ver src/lib/auth.ts). NUNCA exponer passwordHash fuera de este módulo o de
// auth — las respuestas de API no deben contener hashes ni salts.

export interface User {
  id: string;
  email: string;
  passwordHash: string;
  /** Nombre de perfil editable por el usuario (opcional, back-compat). */
  name?: string;
  createdAt: number;
  updatedAt: number;
}

/** Error de email duplicado (violación del UNIQUE de Postgres: código 23505). */
export class DuplicateEmailError extends Error {
  constructor(email: string) {
    super(`Ya existe una cuenta con el email ${email}`);
    this.name = "DuplicateEmailError";
  }
}

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string | null;
  created_at: string;
  updated_at: string;
}

const USER_COLUMNS = "id,email,password_hash,name,created_at,updated_at";

function mapUser(row: UserRow): User {
  const createdAt = Date.parse(row.created_at);
  const updatedAt = Date.parse(row.updated_at);
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    name: row.name ?? undefined,
    createdAt: Number.isNaN(createdAt) ? Date.now() : createdAt,
    updatedAt: Number.isNaN(updatedAt) ? Date.now() : updatedAt,
  };
}

function logDbError(operation: string, error: unknown): void {
  // El objeto completo de PostgrestError trae `hint` y `code`, que suelen
  // explicar la causa real; loguear solo message lo esconde.
  console.error(`[users] ${operation} falló:`, error);
}

/** Normaliza un email: trim + lowercase (única forma de comparar emails). */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Busca un usuario por email normalizado (trim + lowercase). */
export async function getUserByEmail(email: string): Promise<User | undefined> {
  const { data, error } = await getDb()
    .from("users")
    .select(USER_COLUMNS)
    .eq("email", normalizeEmail(email))
    .maybeSingle();

  if (error) {
    logDbError("getUserByEmail", error);
    throw new Error("No se pudo leer el usuario en la base de datos");
  }
  return data ? mapUser(data as UserRow) : undefined;
}

/**
 * Crea un usuario con su password YA HASHADA (nunca en claro). El email se
 * normaliza antes de persistir. Lanza DuplicateEmailError si ya existe
 * (carrera entre el chequeo del route y el insert).
 */
export async function createUser(
  email: string,
  passwordHash: string
): Promise<User> {
  const normalized = normalizeEmail(email);
  const { data, error } = await getDb()
    .from("users")
    .insert({ email: normalized, password_hash: passwordHash })
    .select(USER_COLUMNS)
    .single();

  if (error) {
    if (error.code === "23505") throw new DuplicateEmailError(normalized);
    logDbError("createUser", error);
    throw new Error("No se pudo crear el usuario en la base de datos");
  }
  return mapUser(data as UserRow);
}

/**
 * Actualiza el nombre de perfil de un usuario (trim + límite de 60 chars).
 * Devuelve el usuario actualizado o undefined si el email no existe.
 */
export async function updateUserName(
  email: string,
  name: string
): Promise<User | undefined> {
  const trimmed = name.trim().slice(0, 60);
  const { data, error } = await getDb()
    .from("users")
    .update({ name: trimmed, updated_at: new Date().toISOString() })
    .eq("email", normalizeEmail(email))
    .select(USER_COLUMNS)
    .maybeSingle();

  if (error) {
    logDbError("updateUserName", error);
    throw new Error("No se pudo actualizar el usuario en la base de datos");
  }
  return data ? mapUser(data as UserRow) : undefined;
}

/**
 * Usuario expuesto al panel admin: sin password_hash ni datos sensibles.
 */
export interface PublicUser {
  id: string;
  email: string;
  name: string | null;
  createdAt: number;
}

/**
 * Lista los clientes registrados (más recientes primero), sin hashes.
 * Solo para el panel admin: la ruta valida la sesión antes de llamarla.
 */
export async function listUsers(limit = 500): Promise<PublicUser[]> {
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 1000);
  const { data, error } = await getDb()
    .from("users")
    .select("id,email,name,created_at")
    .order("created_at", { ascending: false })
    .limit(safeLimit);

  if (error) {
    logDbError("listUsers", error);
    throw new Error("No se pudieron leer los clientes registrados");
  }

  return (data as Array<{
    id: string;
    email: string;
    name: string | null;
    created_at: string;
  }>).map((row) => {
    const createdAt = Date.parse(row.created_at);
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      createdAt: Number.isNaN(createdAt) ? Date.now() : createdAt,
    };
  });
}

// ---------------------------------------------------------------------------
// Demo user (design D3): `demo@soundtouch.local`.
// La password demo NUNCA vive en source — llega por env (`.env.example`
// documenta DEMO_USER_PASSWORD) y se hashea con scrypt en runtime, nunca
// precomputada. Sin env configurado → el demo user no se siembra
// (best-effort; el store de usuarios sigue funcionando).
// ---------------------------------------------------------------------------
const DEMO_USER_EMAIL_DEFAULT = "demo@soundtouch.local";

function readDemoCredentials(): { email: string; password: string } | null {
  const email = process.env.DEMO_USER_EMAIL ?? DEMO_USER_EMAIL_DEFAULT;
  const password = process.env.DEMO_USER_PASSWORD;
  if (!password) return null;
  return { email, password };
}

/**
 * Siembra el usuario demo si el store está vacío. Idempotente: la unique de
 * email evita duplicados si dos requests concurrentes intentan sembrarlo.
 * Devuelve el usuario creado o null (store no vacío, demo no configurado, o
 * carrera perdida contra otro seed).
 */
export async function ensureDemoUser(): Promise<User | null> {
  const demo = readDemoCredentials();
  if (!demo) return null;

  const db = getDb();
  const { count, error: countError } = await db
    .from("users")
    .select("id", { count: "exact", head: true });

  if (countError) {
    logDbError("ensureDemoUser (count)", countError);
    throw new Error("No se pudo verificar el store de usuarios");
  }
  if ((count ?? 0) > 0) return null;

  const passwordHash = await hashPassword(demo.password);
  const { data, error } = await db
    .from("users")
    .insert({ email: normalizeEmail(demo.email), password_hash: passwordHash })
    .select(USER_COLUMNS)
    .single();

  if (error) {
    if (error.code === "23505") return null; // otro request ganó la carrera
    logDbError("ensureDemoUser (insert)", error);
    throw new Error("No se pudo sembrar el usuario demo");
  }
  return mapUser(data as UserRow);
}
