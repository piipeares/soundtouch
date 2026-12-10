import { createHmac, timingSafeEqual } from "node:crypto";

// Integración con Mercado Pago (Checkout Pro) por REST, sin SDK.
//
// Todo es OPCIONAL: sin MP_ACCESS_TOKEN, `isMercadoPagoConfigured()` es false y
// el sitio oculta el botón de reserva; las rutas responden 503 con un mensaje
// claro. Así el deploy funciona antes de tener credenciales.
//
// Variables:
//   MP_ACCESS_TOKEN      (secreto, server)  — requerido para crear preferencias
//   MP_WEBHOOK_SECRET    (secreto, server)  — valida la firma del webhook
//   MP_DEPOSIT_PERCENT   (opcional)         — % de seña, default 10
//   NEXT_PUBLIC_SITE_URL                    — base para back_urls/notification
//
// El catálogo está en USD: la seña se convierte a ARS con business.exchangeRate
// porque Mercado Pago Argentina cobra en pesos.

const MP_API = "https://api.mercadopago.com";

export const DEFAULT_DEPOSIT_PERCENT = 10;

export class MercadoPagoConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MercadoPagoConfigError";
  }
}

export function readAccessToken(): string | null {
  const value = process.env.MP_ACCESS_TOKEN?.trim();
  return value ? value : null;
}

export function readWebhookSecret(): string | null {
  const value = process.env.MP_WEBHOOK_SECRET?.trim();
  return value ? value : null;
}

/** ¿Hay credenciales para cobrar? (sin access token no se crea preferencia). */
export function isMercadoPagoConfigured(): boolean {
  return Boolean(readAccessToken());
}

/** Porcentaje de seña (1–100). Default 10. */
export function readDepositPercent(): number {
  const raw = Number(process.env.MP_DEPOSIT_PERCENT);
  if (!Number.isFinite(raw) || raw <= 0 || raw > 100) {
    return DEFAULT_DEPOSIT_PERCENT;
  }
  return raw;
}

/** Base pública del sitio (sin slash final). */
export function readSiteUrl(): string {
  const value =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : "");
  return (value || "http://localhost:3000").replace(/\/$/, "");
}

export interface PreferenceInput {
  reservationId: string;
  title: string;
  /** Monto de la seña, ya convertido a ARS. */
  amountArs: number;
  payerEmail?: string | null;
  siteUrl: string;
}

export interface PreferenceResult {
  id: string;
  initPoint: string;
}

/**
 * Crea una preferencia de Checkout Pro. Devuelve el id y el init_point
 * (URL de checkout a la que se redirige al cliente).
 */
export async function createPreference(
  input: PreferenceInput
): Promise<PreferenceResult> {
  const accessToken = readAccessToken();
  if (!accessToken) {
    throw new MercadoPagoConfigError("Falta MP_ACCESS_TOKEN");
  }

  const expiration = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const base = input.siteUrl;

  const body = {
    items: [
      {
        id: input.reservationId,
        title: `Seña · ${input.title}`.slice(0, 250),
        quantity: 1,
        currency_id: "ARS",
        unit_price: input.amountArs,
      },
    ],
    ...(input.payerEmail ? { payer: { email: input.payerEmail } } : {}),
    external_reference: input.reservationId,
    notification_url: `${base}/api/webhooks/mercadopago`,
    back_urls: {
      success: `${base}/favoritos?reserva=success`,
      pending: `${base}/favoritos?reserva=pending`,
      failure: `${base}/favoritos?reserva=failure`,
    },
    auto_return: "approved",
    statement_descriptor: "SOUNDTOUCH",
    expires: true,
    date_of_expiration: expiration,
  };

  const res = await fetch(`${MP_API}/checkout/preferences`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error("[mercadopago] preference falló:", res.status, detail);
    throw new Error("Mercado Pago rechazó la creación de la reserva");
  }

  const data = (await res.json()) as {
    id?: string;
    init_point?: string;
    sandbox_init_point?: string;
  };
  const id = data.id;
  const initPoint = data.init_point ?? data.sandbox_init_point;
  if (!id || !initPoint) {
    throw new Error("Mercado Pago devolvió una preferencia incompleta");
  }
  return { id, initPoint };
}

export interface PaymentInfo {
  id: string;
  status: string;
  externalReference: string | null;
  paymentMethodId: string | null;
  /** Monto realmente pagado (para validar contra la reserva). */
  transactionAmount: number | null;
  currencyId: string | null;
}

/** Lee un pago por id (usado por el webhook, nunca confiar en el payload). */
export async function getPayment(paymentId: string): Promise<PaymentInfo> {
  const accessToken = readAccessToken();
  if (!accessToken) {
    throw new MercadoPagoConfigError("Falta MP_ACCESS_TOKEN");
  }

  const res = await fetch(`${MP_API}/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error("[mercadopago] getPayment falló:", res.status, detail);
    throw new Error("No se pudo leer el pago en Mercado Pago");
  }

  const data = (await res.json()) as {
    id?: number | string;
    status?: string;
    external_reference?: string | null;
    payment_method_id?: string | null;
    transaction_amount?: number | string | null;
    currency_id?: string | null;
  };

  const rawAmount = data.transaction_amount;
  const amount =
    rawAmount === null || rawAmount === undefined ? null : Number(rawAmount);

  return {
    id: String(data.id ?? paymentId),
    status: data.status ?? "unknown",
    externalReference: data.external_reference ?? null,
    paymentMethodId: data.payment_method_id ?? null,
    transactionAmount: Number.isFinite(amount as number) ? (amount as number) : null,
    currencyId: data.currency_id ?? null,
  };
}

/**
 * Valida la firma `x-signature` del webhook.
 *
 * Formato esperado del header: `ts=<epoch>,v1=<hmacHex>` y manifest
 * `id:<data.id>;request-id:<x-request-id>;ts:<ts>;` con HMAC-SHA256 del
 * webhook secret. Sin secret configurado no se puede validar: devolvemos true
 * (el flujo igual re-consulta el pago real a la API antes de tocar la DB).
 */
export function verifyWebhookSignature(params: {
  xSignature: string | null;
  xRequestId: string | null;
  dataId: string | null;
}): boolean {
  const secret = readWebhookSecret();
  if (!secret) return true;
  if (!params.xSignature || !params.dataId) return false;

  const parts = params.xSignature.split(",");
  let ts: string | null = null;
  let hash: string | null = null;
  for (const part of parts) {
    const [key, value] = part.split("=");
    if (key?.trim() === "ts") ts = value?.trim() ?? null;
    if (key?.trim() === "v1") hash = value?.trim() ?? null;
  }
  if (!ts || !hash) return false;

  const manifest = `id:${params.dataId};request-id:${
    params.xRequestId ?? ""
  };ts:${ts};`;
  const expected = createHmac("sha256", secret).update(manifest).digest("hex");

  const expectedBuffer = Buffer.from(expected, "hex");
  const receivedBuffer = Buffer.from(hash, "hex");
  return (
    expectedBuffer.length === receivedBuffer.length &&
    timingSafeEqual(expectedBuffer, receivedBuffer)
  );
}

/** Mapea el status de Mercado Pago al estado de la reserva. */
export function mapPaymentStatus(
  status: string
): "pending" | "approved" | "rejected" | "cancelled" {
  switch (status) {
    case "approved":
      return "approved";
    case "rejected":
      return "rejected";
    case "cancelled":
    case "refunded":
    case "charged_back":
      return "cancelled";
    default:
      return "pending";
  }
}
