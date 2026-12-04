/** Ambiente de Flow al que apunta el cliente. */
export type FlowEnvironment = "sandbox" | "production";

/** URL base de la API REST v3 de Flow por ambiente. */
export const FLOW_API_URLS = {
  sandbox: "https://sandbox.flow.cl/api",
  production: "https://www.flow.cl/api",
} as const satisfies Record<FlowEnvironment, string>;

/** Códigos de estado que devuelve `payment/getStatus*`. */
export const FlowPaymentStatusCode = {
  PENDING: 1,
  PAID: 2,
  REJECTED: 3,
  CANCELLED: 4,
} as const;

export type FlowPaymentStatusCode =
  (typeof FlowPaymentStatusCode)[keyof typeof FlowPaymentStatusCode];

/** `paymentMethod = 9`: el pagador elige entre todos los medios habilitados en el comercio. */
export const FLOW_PAYMENT_METHOD_ALL = 9;

/** Valor aceptado como parámetro de una llamada a Flow. `undefined`/`null` se omiten. */
export type FlowParamValue = string | number | boolean | null | undefined;

export type FlowParams = Record<string, FlowParamValue>;

/** Implementación de `fetch` compatible (la global de Node 18+, undici, etc.). */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface FlowClientOptions {
  /** API key del comercio (Flow → Mis datos → Integración). */
  apiKey: string;
  /** Secret key del comercio. Nunca la expongas en el navegador. */
  secretKey: string;
  /** Ambiente. Por defecto `"sandbox"`. */
  environment?: FlowEnvironment;
  /** Sobrescribe la URL base (por ejemplo, para un proxy). Tiene prioridad sobre `environment`. */
  baseUrl?: string;
  /** Implementación de `fetch`. Por defecto la global. */
  fetch?: FetchLike;
  /** Timeout por request en milisegundos. Por defecto 15000. */
  timeoutMs?: number;
}

export interface CreatePaymentParams {
  /** Identificador único de la orden en tu comercio. */
  commerceOrder: string;
  /** Descripción de la orden. */
  subject: string;
  /** Monto. Para CLP debe ser un entero positivo. */
  amount: number;
  /** Email del pagador. */
  email: string;
  /** URL a la que Flow hace POST (server-to-server) con `token` al confirmar el pago. */
  urlConfirmation: string;
  /** URL a la que vuelve el navegador del pagador (Flow envía `token`). */
  urlReturn: string;
  /** Moneda. Por defecto `"CLP"`. */
  currency?: string;
  /** Medio de pago. Por defecto {@link FLOW_PAYMENT_METHOD_ALL} (9). */
  paymentMethod?: number;
  /** Datos adicionales. Un objeto se serializa como JSON. */
  optional?: Record<string, string | number | boolean> | string;
  /** Segundos hasta que la orden expira en Flow. */
  timeout?: number;
  /** Identificador de comercio asociado (marketplaces). */
  merchantId?: string;
  /** Moneda en la que se cobra al pagador, si difiere de `currency`. */
  payment_currency?: string;
  /** Parámetros adicionales que Flow acepte y esta librería no tipa explícitamente. */
  extraParams?: FlowParams;
}

/** Respuesta cruda de `payment/create`. */
export interface FlowCreatePaymentResponse {
  url: string;
  token: string;
  flowOrder: number;
}

export interface CreatePaymentResult extends FlowCreatePaymentResponse {
  /** URL lista para redirigir al pagador: `${url}?token=${token}`. */
  redirectUrl: string;
}

export interface FlowPaymentData {
  date: string | null;
  media: string | null;
  conversionDate?: string | null;
  conversionRate?: number | null;
  amount: number | string | null;
  currency: string | null;
  fee: number | string | null;
  balance?: number | string | null;
  transferDate?: string | null;
}

export interface FlowPendingInfo {
  media?: string | null;
  date?: string | null;
}

/** Respuesta de `payment/getStatus`, `getStatusByCommerceId` y `getStatusByFlowOrder`. */
export interface FlowPaymentStatus {
  flowOrder: number;
  commerceOrder: string;
  requestDate: string;
  status: FlowPaymentStatusCode;
  subject: string;
  currency: string;
  amount: number;
  payer: string;
  optional?: Record<string, unknown> | null;
  pending_info?: FlowPendingInfo | null;
  paymentData?: FlowPaymentData | null;
  merchantId?: string | null;
}

/** Lo que el comercio espera del pago; se compara contra la respuesta de Flow. */
export interface ExpectedPayment {
  commerceOrder?: string;
  amount?: number;
  currency?: string;
}

export interface VerifyConfirmationOptions {
  /** Si se indica, `verifyConfirmation` lanza un error si el pago no coincide. */
  expected?: ExpectedPayment;
}

export interface FlowConfirmation {
  /** Token recibido en la confirmación. */
  token: string;
  /** Estado del pago consultado directamente a Flow (llamada firmada). */
  payment: FlowPaymentStatus;
  /** `true` si `payment.status === 2`. */
  paid: boolean;
}

/**
 * Lo que acepta `extractFlowToken` / `verifyConfirmation`:
 * - un `Request` web (Next.js App Router, Hono, Remix, Workers…)
 * - un cuerpo ya parseado (`req.body` de Express con `express.urlencoded()`)
 * - `URLSearchParams` o el cuerpo crudo `application/x-www-form-urlencoded`
 */
export type ConfirmationInput =
  | Request
  | URLSearchParams
  | string
  | { token?: unknown; [key: string]: unknown };
