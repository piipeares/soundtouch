# SoundTouch Instrumentos

Vidriera de instrumentos musicales premium. Los compradores contactan directo al dueño por WhatsApp o email. Next.js 16 (App Router) + React 19 + Tailwind CSS 4 + TypeScript strict.

## Stack

- **Framework**: Next.js 16.2.4 (App Router, server-first: la home es Server Component estática/ISR con una isla client para el catálogo)
- **UI**: Tailwind 4 (`@theme` en `globals.css`), Framer Motion, lucide-react
- **Tipografía**: Fraunces (display) + Plus Jakarta Sans (texto), vía `next/font`
- **Diseño**: sistema "noir + amber" — dark en todo el sitio (`#09090B` / `#131316` / acento `#FFB74D`)

## Comandos

```bash
npm run dev     # dev server (http://localhost:3000)
npm run build   # producción
npm run start   # servir build
npm run lint    # ESLint
npx tsc --noEmit # typecheck
npm run songs:generate # regenera la base masiva de SoundMatch
```

## Configuración (`.env`)

Copiá `.env.example` a `.env.local` y completá:

| Variable | Descripción |
|---|---|
| `NEXT_PUBLIC_BUSINESS_NAME` | Nombre del negocio (navbar, metadata, JSON-LD) |
| `NEXT_PUBLIC_BUSINESS_WHATSAPP` | Teléfono WhatsApp (formato internacional sin `+`, ej. `5491131736468`) |
| `NEXT_PUBLIC_BUSINESS_EMAIL` | Email de contacto |
| `NEXT_PUBLIC_BUSINESS_CITY` | Ciudad del negocio |
| `NEXT_PUBLIC_SITE_URL` | URL pública del sitio (SEO: sitemap, canonical, OG) |
| `NEXT_PUBLIC_EXCHANGE_RATE` | Tasa ARS/USD para el toggle de moneda |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Credenciales del panel admin (`/admin`) |
| `SESSION_SECRET` | Secreto para firmar las cookies de sesión HMAC-SHA256 |
| `SUPABASE_URL` | URL del proyecto Supabase (usuarios + favoritos) |
| `SUPABASE_SERVICE_ROLE_KEY` | Service role key de Supabase — **secreta, server-only** |

Generar secreto: `node -e "console.log(crypto.randomBytes(32).toString('base64url'))"`

### Deploy en Vercel

1. Crear un proyecto en Supabase y ejecutar `supabase/schema.sql` en el SQL Editor (una sola vez).
2. En Vercel → Settings → Environment Variables configurar: `SESSION_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` y las `NEXT_PUBLIC_*`.
3. Opcionales (integración activa solo si están): `RESEND_API_KEY`, `EMAIL_FROM`, `ADMIN_NOTIFICATION_EMAIL` (emails) y `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, `MP_DEPOSIT_PERCENT` (Reserva Flex).
4. Redeploy. Sin `SESSION_SECRET` el login responde 503; sin Supabase, usuarios/favoritos/catálogo responden 503 o caen al seed (lecturas); sin Mercado Pago, el botón de reserva no se muestra.

## Datos y persistencia

- **Catálogo**: Supabase (`public.instruments`, payload `jsonb` en `data` + `sort_order`). Store: `src/lib/store/instruments.ts`; auto-siembra desde `src/lib/seed.ts` si la tabla está vacía. Las altas/ediciones/bajas del admin **persisten** en Vercel y la home/detalle las reflejan (`revalidatePath`).
- **Usuarios y favoritos**: Supabase (Postgres). `supabase/schema.sql` crea `public.users` y `public.favorites` con RLS habilitado. Stores: `src/lib/store/users.ts` y `src/lib/store/favorites.ts`. Funciona multi-instancia; reemplaza los viejos JSON locales que fallaban con `EROFS` en serverless.
- **Leads / consultas**: `public.leads`. Se registran antes de derivar a WhatsApp (formulario global, ver más abajo). Store: `src/lib/store/leads.ts`; lectura solo admin.
- **Reservas / señas**: `public.reservations`. Estado `pending → approved | rejected | expired | cancelled`, correlación por `mp_preference_id` / `external_reference`. Store: `src/lib/store/reservations.ts`.
- **Sesiones**: cookies HMAC-SHA256 firmadas con `SESSION_SECRET` (`src/lib/auth.ts`). No requieren DB; la DB solo guarda cuentas, favoritos, leads y reservas.

## Leads y Reserva Flex

- **Captura de leads**: `src/components/leads/LeadCaptureGate.tsx` intercepta los clicks en links `wa.me` a nivel documento y muestra un formulario (nombre + email o teléfono). Al enviar, `POST /api/leads` guarda el lead y recién ahí abre WhatsApp. Incluye honeypot y rate limit en memoria. El instrumento se detecta por `data-lead-instrument-*` o del mensaje precargado.
- **Reserva Flex**: si `MP_ACCESS_TOKEN` está configurado, la ficha muestra "Reservar con seña (N%)". `POST /api/checkout` (sesión customer) calcula la seña (`precio USD × % × NEXT_PUBLIC_EXCHANGE_RATE`), crea la reserva `pending` y una preferencia de Checkout Pro, y redirige a Mercado Pago.
- **Webhook**: `POST /api/webhooks/mercadopago` valida la firma (si hay `MP_WEBHOOK_SECRET`), re-consulta el pago real a la API y actualiza el estado de la reserva (idempotente).
- **Perfil**: `/favoritos` lista las reservas del cliente con su estado.
- **Emails**: `src/lib/notifications.ts` (Resend). Avisa al admin y al cliente en consultas, registros y cambios de reserva. Sin `RESEND_API_KEY` + `EMAIL_FROM` es un no-op silencioso.

## SoundMatch

- **Base curada**: 100 canciones con roles/tags a medida en `src/lib/songMatcher.ts`.
- **Base masiva**: `src/data/songs.generated.json` — 3.040 canciones con perfil estimado por género.
- **Regenerar**: `npm run songs:generate` descarga el dataset público Spotify Tracks (114k) a `data/` (gitignored), lo mapea a los 21 géneros del motor y reescribe el JSON. No requiere API keys.
- **Runtime**: `POST /api/recommend` no llama servicios externos. Si el endpoint falla, el cliente cae a la base curada.
- **Instrumentos conceptuales**: `src/data/fictional-instruments.json`, sumados al seed para cubrir todos los roles sonoros.

## Estructura

```
src/
├── app/
│   ├── page.tsx              # Home: server component + secciones (Nosotros, Catálogo, Cómo comprar, Testimonios, Garantía, Contacto)
│   ├── producto/[id]/        # Detalle (server, ISR-able): oferta, moneda, specs, JSON-LD Product
│   ├── admin/                # Panel CRUD (login + dashboard) — sesión por cookie firmada HttpOnly
│   ├── api/instruments/      # CRUD REST (protected: POST/PUT/DELETE requieren sesión)
│   ├── api/auth/             # Login/logout/verificación de sesión
│   ├── sitemap.ts / robots.ts / opengraph-image.tsx
├── components/               # layout/, product/, home/, admin/, ui/
├── context/CurrencyContext.tsx  # Toggle USD/ARS (persistido en localStorage)
├── config/business.ts        # Fuente única de contacto del negocio (env-backable)
├── lib/                      # seed, catalog (helpers puros), store (Supabase + JSON), utils
└── types/index.ts            # Instrument, categorías, condiciones, labels
```

## SEO

- `metadataBase` + canonical, OpenGraph, sitemap.xml (16 URLs), robots.txt (desindexa /admin y /api), OG image 1200×630.
- JSON-LD: `Store` (home) y `Product` (detalle) con scrub anti-XSS.

## Admin

`/admin` (login con `ADMIN_EMAIL`/`ADMIN_PASSWORD` de `.env.local`) con cuatro tabs: **Instrumentos** (crear/editar/borrar, persistido en Supabase), **Clientes** (cuentas registradas), **Consultas** (leads con estado nuevo/contactado/cerrado) y **Reservas** (señas con estado de pago).