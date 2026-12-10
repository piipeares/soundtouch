import { getDb } from "@/lib/store/db";
import { normalizeEmail } from "@/lib/store/users";

// Store de favoritos sobre Supabase (Postgres).
//
// Antes escribía `data/favorites.json` con node:fs, imposible en Vercel
// (filesystem read-only + data/ gitignored). Ahora cada favorito es una fila
// de public.favorites (ver supabase/schema.sql):
//   user_email text, instrument_id text, created_at timestamptz
// con PK compuesta (user_email, instrument_id) → semántica de conjunto,
// sin duplicados ni lost updates entre instancias.
//
// Se indexa por email (no por user_id) para no requerir un JOIN en cada
// lectura: el email es la clave de la sesión firmada.

function logDbError(operation: string, error: unknown): void {
  console.error(`[favorites] ${operation} falló:`, error);
}

function sanitizeId(id: string): string {
  return id.trim();
}

/** Devuelve la lista de favoritos del usuario ([] si no tiene). */
export async function getFavorites(userEmail: string): Promise<string[]> {
  const { data, error } = await getDb()
    .from("favorites")
    .select("instrument_id")
    .eq("user_email", normalizeEmail(userEmail))
    .order("created_at", { ascending: true });

  if (error) {
    logDbError("getFavorites", error);
    throw new Error("No se pudieron leer los favoritos en la base de datos");
  }
  return (data ?? []).map((row) => (row as { instrument_id: string }).instrument_id);
}

/**
 * Toggle idempotente: agrega el id si falta, lo quita si existe.
 * La PK compuesta garantiza que un doble insert concurrente no duplique.
 * Devuelve la lista resultante del usuario.
 */
export async function toggleFavorite(
  userEmail: string,
  instrumentId: string
): Promise<string[]> {
  const email = normalizeEmail(userEmail);
  const id = sanitizeId(instrumentId);

  const current = await getFavorites(email);
  if (current.includes(id)) {
    return removeFavorite(email, id);
  }

  const { error } = await getDb()
    .from("favorites")
    .insert({ user_email: email, instrument_id: id });

  // 23505 = otro request concurrente ya insertó el mismo par → el resultado
  // deseado (idempotente), no es un error.
  if (error && error.code !== "23505") {
    logDbError("toggleFavorite (insert)", error);
    throw new Error("No se pudo guardar el favorito en la base de datos");
  }

  return getFavorites(email);
}

/**
 * Quita un favorito explícito. Idempotente: remover un id ausente responde
 * sin error. Devuelve la lista resultante del usuario.
 */
export async function removeFavorite(
  userEmail: string,
  instrumentId: string
): Promise<string[]> {
  const email = normalizeEmail(userEmail);
  const id = sanitizeId(instrumentId);

  const { error } = await getDb()
    .from("favorites")
    .delete()
    .eq("user_email", email)
    .eq("instrument_id", id);

  if (error) {
    logDbError("removeFavorite", error);
    throw new Error("No se pudo quitar el favorito de la base de datos");
  }

  return getFavorites(email);
}
