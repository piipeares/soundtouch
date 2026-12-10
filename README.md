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
3. Redeploy. Sin `SESSION_SECRET` el login responde 503; sin Supabase, usuarios y favoritos responden 503 con el detalle de la variable faltante.

## Datos y persistencia

- **Catálogo**: `src/lib/seed.ts` — 15 instrumentos reales + 40 conceptuales (ficticios) con `fineType`/`traits` explícitos. Store en `data/instruments.json` (gitignored, auto-seed/reseed). En Vercel el filesystem es read-only: la lectura cae al seed en memoria y las **escrituras del admin no persisten** (pendiente migrar el catálogo a la DB).
- **Usuarios y favoritos**: Supabase (Postgres). `supabase/schema.sql` crea `public.users` y `public.favorites` con RLS habilitado. Stores: `src/lib/store/users.ts` y `src/lib/store/favorites.ts`. Funciona multi-instancia; reemplaza los viejos JSON locales que fallaban con `EROFS` en serverless.
- **Sesiones**: cookies HMAC-SHA256 firmadas con `SESSION_SECRET` (`src/lib/auth.ts`). No requieren DB; la DB solo guarda cuentas y favoritos.
- **Límite del catálogo**: el store JSON es single-process. La home usa ISR (revalidate 60 s) + `revalidatePath("/")` tras writes.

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

`/admin` (login con `ADMIN_EMAIL`/`ADMIN_PASSWORD` de `.env.local`). CRUD completo: crear (POST), editar (PUT, no duplica), borrar (DELETE, con confirmación). Los cambios persisten en `data/instruments.json` y el catálogo público los refleja **en local**. En Vercel el filesystem es read-only: el catálogo se sirve desde el seed y las ediciones del admin no persisten (pendiente migrar el catálogo a Supabase).