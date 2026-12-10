import { revalidatePath } from "next/cache";
import { Instrument } from "@/types";
import { instruments as seedInstruments } from "@/lib/seed";
import { getDb } from "@/lib/store/db";

// Store del catálogo sobre Supabase (tabla public.instruments).
//
// - Seed automático: al leer, si la tabla está vacía se siembra desde
//   src/lib/seed.ts con upsert idempotente (ignoreDuplicates), así dos
//   procesos concurrentes no duplican filas ni pisan ediciones del admin.
// - `data` guarda el Instrument completo como jsonb; `sort_order` preserva el
//   orden curado (seed) y el de las altas nuevas (max + 1).
// - Fallback: si Supabase no está configurado o falla la lectura, se devuelve
//   el seed en memoria para que home/fichas/sitemap sigan renderizando (el
//   build no depende de la DB). Las mutaciones, en cambio, siempre fallan
//   ruidosamente: nunca simulamos una escritura que no persistió.
// - Tras cada escritura exitosa se revalida "/" y "/producto/[id]" para que
//   home y detalle reflejen los cambios (revalidatePath).

const TABLE = "instruments";

/** Shape mínimo para descartar filas con jsonb corrupto. */
function isInstrument(value: unknown): value is Instrument {
  return (
    value !== null &&
    typeof value === "object" &&
    typeof (value as Instrument).id === "string" &&
    typeof (value as Instrument).name === "string" &&
    typeof (value as Instrument).price === "number"
  );
}

function revalidateCatalog(): void {
  revalidatePath("/");
  revalidatePath("/producto/[id]", "page");
}

/**
 * Siembra la tabla con el catálogo curado. Idempotente: las filas existentes
 * se respetan (ignoreDuplicates), así nunca pisa ediciones hechas en el admin.
 */
async function seedStore(): Promise<Instrument[]> {
  const db = getDb();
  const rows = seedInstruments.map((instrument, index) => ({
    id: instrument.id,
    data: instrument,
    sort_order: index,
  }));

  if (rows.length === 0) return [];

  const { error } = await db
    .from(TABLE)
    .upsert(rows, { onConflict: "id", ignoreDuplicates: true });

  if (error) throw new Error(error.message);
  return [...seedInstruments];
}

// ---------------------------------------------------------------------------
// API pública
// ---------------------------------------------------------------------------

/**
 * Lista completa del catálogo, ordenada por `sort_order` y `created_at`.
 * Si la tabla está vacía la siembra; si la DB no está disponible devuelve el
 * seed en memoria (lectura resiliente).
 */
export async function readInstruments(): Promise<Instrument[]> {
  try {
    const db = getDb();
    const { data, error } = await db
      .from(TABLE)
      .select("data")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });

    if (error) throw new Error(error.message);
    if (!data || data.length === 0) return await seedStore();

    const instruments = data
      .map((row) => (row as { data: unknown }).data)
      .filter(isInstrument);

    // Filas presentes pero todas corruptas: es preferible el seed en memoria
    // a una home vacía (y queda el warning para diagnosticar).
    if (instruments.length === 0) {
      console.warn(
        "[store] todas las filas de instruments tienen jsonb inválido; usando seed en memoria"
      );
      return [...seedInstruments];
    }

    return instruments;
  } catch (error) {
    console.warn(
      "[store] catálogo no disponible en Supabase; usando seed en memoria:",
      error
    );
    return [...seedInstruments];
  }
}

/**
 * Busca un instrumento por id. Usa `readInstruments` para garantizar la
 * siembra y el mismo fallback que la lectura pública.
 */
export async function getInstrumentById(
  id: string
): Promise<Instrument | undefined> {
  const list = await readInstruments();
  return list.find((instrument) => instrument.id === id);
}

/** Crea un instrumento al final del orden (max sort_order + 1). */
export async function createInstrument(
  instrument: Instrument
): Promise<Instrument> {
  const db = getDb();

  // Si la tabla está vacía, sembramos ANTES de calcular el orden: evita que
  // una alta sobre catálogo vacío use sort_order 1 (colisión con el seed) y
  // que el catálogo quede sin sembrar por no haber pasado por una lectura.
  const { count, error: countError } = await db
    .from(TABLE)
    .select("id", { count: "exact", head: true });

  if (countError) throw new Error(countError.message);
  if ((count ?? 0) === 0) await seedStore();

  const { data: lastRow, error: orderError } = await db
    .from(TABLE)
    .select("sort_order")
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (orderError) throw new Error(orderError.message);

  const nextOrder =
    ((lastRow as { sort_order?: number } | null)?.sort_order ?? 0) + 1;

  // Si nace destacado, queda con la marca de tiempo más reciente (arriba de todo).
  const toInsert = instrument.featured
    ? { ...instrument, featuredAt: Date.now() }
    : instrument;

  const { error } = await db.from(TABLE).insert({
    id: instrument.id,
    data: toInsert,
    sort_order: nextOrder,
  });

  if (error) throw new Error(error.message);
  revalidateCatalog();
  return toInsert;
}

/**
 * Reemplaza los campos editables de un instrumento existente, preservando los
 * que no están en el formulario del admin (`specs`, `audio`, `fineType`,
 * `traits`). Sin este merge, cada edición borraba el audio y degradaba
 * SoundMatch.
 *
 * Devuelve null si el id no existe (404 en la API), sin crear duplicados.
 */
export async function updateInstrument(
  id: string,
  instrument: Instrument
): Promise<Instrument | null> {
  const db = getDb();

  const { data: existingRow, error: readError } = await db
    .from(TABLE)
    .select("data")
    .eq("id", id)
    .maybeSingle();

  if (readError) throw new Error(readError.message);
  if (!existingRow) return null;

  const existing = (existingRow as { data: unknown }).data;
  const merged: Instrument = {
    ...(isInstrument(existing) ? existing : ({} as Instrument)),
    ...instrument,
    id,
  };

  // Campos opcionales que el admin puede borrar desde el form: si no vienen en
  // el payload, hay que quitarlos del registro (no conservar el valor viejo).
  if (!("offerPrice" in instrument)) delete merged.offerPrice;
  if (!("discountPercentage" in instrument)) delete merged.discountPercentage;

  // Cada guardado como destacado refresca su marca: el último destacado en
  // guardarse queda arriba de todo en la home. Sin destacado, se limpia.
  if (merged.featured) merged.featuredAt = Date.now();
  else delete merged.featuredAt;

  const { data, error } = await db
    .from(TABLE)
    .update({ data: merged, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id");

  if (error) throw new Error(error.message);
  if (!data || data.length === 0) return null;

  revalidateCatalog();
  return merged;
}

/** Elimina un instrumento. Devuelve false si el id no existía. */
export async function deleteInstrument(id: string): Promise<boolean> {
  const db = getDb();
  const { data, error } = await db
    .from(TABLE)
    .delete()
    .eq("id", id)
    .select("id");

  if (error) throw new Error(error.message);
  if (!data || data.length === 0) return false;

  revalidateCatalog();
  return true;
}
