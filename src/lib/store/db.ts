import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Cliente Supabase SOLO para el servidor (route handlers / server pages).
//
// Usa la service role key: bypassea Row Level Security y NUNCA debe llegar al
// bundle del cliente. Por eso la variable NO lleva prefijo NEXT_PUBLIC_.
//
// La validación es LAZY (mismo patrón que src/lib/auth.ts): `next build`
// importa los módulos de las rutas, y un throw en module load rompería el
// build en el primer deploy cuando todavía no están las env vars. Validamos
// en el borde real —antes de cada operación— y devolvemos 503 con un mensaje
// claro en vez de un 500 opaco.

export class DatabaseConfigError extends Error {
  constructor(missing: string) {
    super(
      `Base de datos no configurada: falta ${missing}. Definí SUPABASE_URL y ` +
        "SUPABASE_SERVICE_ROLE_KEY en Vercel → Settings → Environment Variables " +
        "(o en .env.local para desarrollo)."
    );
    this.name = "DatabaseConfigError";
  }
}

function readUrl(): string | null {
  return process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? null;
}

function readServiceKey(): string | null {
  return process.env.SUPABASE_SERVICE_ROLE_KEY ?? null;
}

/** ¿Están las credenciales de Supabase? Permite responder 503 en vez de 500. */
export function isDatabaseConfigured(): boolean {
  return Boolean(readUrl() && readServiceKey());
}

const DATABASE_CONFIG_ERROR =
  "Base de datos no configurada en el servidor. Faltan SUPABASE_URL y/o " +
  "SUPABASE_SERVICE_ROLE_KEY.";

export { DATABASE_CONFIG_ERROR };

let cachedClient: SupabaseClient | null = null;

/**
 * Devuelve el cliente Supabase (singleton por proceso). Lanza
 * DatabaseConfigError si faltan las env vars.
 */
export function getDb(): SupabaseClient {
  if (cachedClient) return cachedClient;

  const url = readUrl();
  const serviceKey = readServiceKey();
  if (!url) throw new DatabaseConfigError("SUPABASE_URL");
  if (!serviceKey) throw new DatabaseConfigError("SUPABASE_SERVICE_ROLE_KEY");

  cachedClient = createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  return cachedClient;
}
