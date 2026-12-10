-- SoundTouch Instrumentos — schema de users, favorites, instruments, leads y
-- reservations.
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
-- Catálogo de instrumentos
-- El payload completo vive en `data` (jsonb): el shape lo define el tipo
-- Instrument de TypeScript y puede evolucionar sin migraciones por columna.
-- `sort_order` conserva el orden curado del seed y de las altas del admin.
-- Idempotente: se puede correr varias veces sin perder datos.
-- ---------------------------------------------------------------------------
create table if not exists public.instruments (
  id text primary key,
  data jsonb not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists instruments_sort_order_idx
  on public.instruments (sort_order, created_at);

-- ---------------------------------------------------------------------------
-- Leads / consultas
-- Se registra el interesado ANTES de derivarlo a WhatsApp, así el panel puede
-- mostrar todas las consultas recibidas aunque la conversación siga en el
-- teléfono. `instrument_id` / `instrument_name` son opcionales: los CTAs
-- generales (hero, contacto) no tienen producto asociado.
-- ---------------------------------------------------------------------------
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text,
  phone text,
  instrument_id text,
  instrument_name text,
  message text,
  source text not null default 'whatsapp',
  status text not null default 'nuevo',
  created_at timestamptz not null default now()
);

create index if not exists leads_created_at_idx
  on public.leads (created_at desc);

create index if not exists leads_status_idx
  on public.leads (status);

-- ---------------------------------------------------------------------------
-- Reservas / señas (Reserva Flex + Mercado Pago)
-- `status` refleja el ciclo de vida del pago: pending → approved | rejected |
-- expired | cancelled. `amount` es el monto de la seña en la moneda elegida.
-- ---------------------------------------------------------------------------
create table if not exists public.reservations (
  id uuid primary key default gen_random_uuid(),
  instrument_id text not null,
  instrument_name text not null,
  user_email text,
  customer_name text,
  customer_phone text,
  amount numeric(12, 2) not null,
  currency text not null default 'ARS',
  deposit_percent numeric(5, 2),
  status text not null default 'pending',
  mp_preference_id text,
  mp_payment_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists reservations_created_at_idx
  on public.reservations (created_at desc);

create index if not exists reservations_user_email_idx
  on public.reservations (user_email);

create index if not exists reservations_status_idx
  on public.reservations (status);

-- ---------------------------------------------------------------------------
-- RLS: habilitado y sin policies → acceso público denegado.
-- ---------------------------------------------------------------------------
alter table public.users enable row level security;
alter table public.favorites enable row level security;
alter table public.instruments enable row level security;
alter table public.leads enable row level security;
alter table public.reservations enable row level security;
