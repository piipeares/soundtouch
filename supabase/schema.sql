-- SoundTouch Instrumentos — schema de usuarios y favoritos
--
-- Cómo usarlo:
--   1. Entrá a tu proyecto de Supabase → SQL Editor → New query.
--   2. Pegá TODO este archivo y ejecutalo (Run).
--   3. En Vercel, configurá SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY
--      (Project Settings → API). La service role key es SECRETA: nunca
--      la pongas con prefijo NEXT_PUBLIC_.
--
-- Row Level Security queda habilitado SIN policies: los roles públicos
-- (anon/authenticated) no pueden leer ni escribir. Las route handlers usan
-- la service role key, que bypassea RLS. Es el patrón correcto para un
-- backend propio con sesiones HMAC: la DB no se expone directo al cliente.

-- ---------------------------------------------------------------------------
-- Usuarios
-- ---------------------------------------------------------------------------
create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text not null,
  name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Favoritos (PK compuesta = semántica de conjunto, sin duplicados)
-- Se indexa por email porque el email es la clave de la sesión firmada.
-- Sin FK a users: una cookie vieja con un email ya inexistente no debe
-- romper el toggle; el peor caso es una fila huérfana invisible.
-- ---------------------------------------------------------------------------
create table if not exists public.favorites (
  user_email text not null,
  instrument_id text not null,
  created_at timestamptz not null default now(),
  primary key (user_email, instrument_id)
);

create index if not exists favorites_user_email_idx
  on public.favorites (user_email);

-- ---------------------------------------------------------------------------
-- RLS: habilitado y sin policies → acceso público denegado.
-- ---------------------------------------------------------------------------
alter table public.users enable row level security;
alter table public.favorites enable row level security;
