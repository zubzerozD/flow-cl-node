/** Versión actual del cliente `flow-cl-node`. */
export const FLOW_CLIENT_VERSION = "0.2.0";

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

/** Intervalos de cobro soportados por `plans/create`. */
export const FlowPlanInterval = {
  DAILY: 1,
  WEEKLY: 2,
  MONTHLY: 3,
  YEARLY: 4,
} as const;

export type FlowPlanInterval = (typeof FlowPlanInterval)[keyof typeof FlowPlanInterval];

/** `paymentMethod = 9`: el pagador elige entre todos los medios habilitados en el comercio. */
export const FLOW_PAYMENT_METHOD_ALL = 9;

/** Valor aceptado como parámetro de una llamada a Flow. `undefined`/`null` se omiten. */
export type FlowParamValue = string | number | boolean | null | undefined;

export type FlowParams = Record<string, FlowParamValue>;

/** Implementación de `fetch` compatible (la global de Node 18+, undici, etc.). */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface FlowClientOptions {
  /** API key del comercio (Flow -> Mis datos -> Integración). */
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
  /** Reintentos automáticos para llamadas `GET` ante errores transitorios. Por defecto 0. */
  retries?: number;
  /** Espera base en milisegundos para backoff exponencial entre reintentos. Por defecto 300. */
  retryDelayMs?: number;
  /** Header `User-Agent` personalizado, o `false` para omitirlo. */
  userAgent?: string | false;
}

export interface FlowRequestOptions {
  /** Señal externa para cancelar la petición (y cualquier espera de reintento). */
  signal?: AbortSignal | undefined;
  /** Sobrescribe el timeout por petición en milisegundos. */
  timeoutMs?: number | undefined;
  /** Sobrescribe los reintentos para esta llamada (solo aplica a `GET`). */
  retries?: number | undefined;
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
  optional?: Record<string, unknown> | string;
  /** Segundos hasta que la orden expira en Flow. */
  timeout?: number;
  /** Identificador de comercio asociado (marketplaces). */
  merchantId?: string;
  /** Moneda en la que se cobra al pagador, si difiere de `currency`. */
  payment_currency?: string;
  /** Parámetros adicionales que Flow acepte y esta librería no tipa explícitamente. */
  extraParams?: FlowParams;
}

export interface CreateEmailPaymentParams {
  /** Identificador único de la orden en tu comercio. */
  commerceOrder: string;
  /** Descripción del cobro. */
  subject: string;
  /** Monto. Para CLP debe ser un entero positivo. */
  amount: number;
  /** Email del pagador al que Flow enviará el enlace de cobro. */
  email: string;
  /** URL a la que Flow hace POST con `token` al confirmar el pago. */
  urlConfirmation: string;
  /** URL a la que vuelve el navegador del pagador. */
  urlReturn: string;
  /** Nombre del pagador. */
  payerName?: string;
  /** Moneda. Por defecto `"CLP"`. */
  currency?: string;
  /** Medio de pago permitido. */
  paymentMethod?: number;
  /** Datos adicionales. Un objeto se serializa como JSON. */
  optional?: Record<string, unknown> | string;
  /** Fecha o vigencia del cobro (según formato aceptado por Flow). */
  validity?: string;
  /** Días posteriores para enviar recordatorio si la orden sigue impaga. */
  forward_days?: number;
  /** Cantidad de veces que se enviará el correo de persistencia. */
  forward_times?: number;
  /** Segundos hasta que la orden expira en Flow. */
  timeout?: number;
  /** Segundos máximos para seleccionar medio de pago en el checkout. */
  checkout_timeout?: number;
  /** Identificador de comercio asociado (marketplaces). */
  merchantId?: string;
  /** Moneda en la que se cobra al pagador, si difiere de `currency`. */
  payment_currency?: string;
  /** Parámetros adicionales que Flow acepte y esta librería no tipa explícitamente. */
  extraParams?: FlowParams;
}

/** Respuesta cruda de `payment/create` y `payment/createEmail`. */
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
  amount: number | string;
  payer: string;
  optional?: Record<string, unknown> | string | null;
  pending_info?: FlowPendingInfo | null;
  paymentData?: FlowPaymentData | null;
  merchantId?: string | null;
}

export interface FlowPaymentAttempt {
  date?: string | null;
  status?: number | string | null;
  responseCode?: string | number | null;
  responseMessage?: string | null;
  media?: string | null;
  [key: string]: unknown;
}

/** Respuesta de `payment/getStatusExtended`. */
export interface FlowPaymentStatusExtended extends FlowPaymentStatus {
  media?: string | null;
  cardNumber?: string | null;
  lastAttempt?: FlowPaymentAttempt | null;
}

export interface GetPaymentsParams {
  /** Fecha de los pagos en formato `YYYY-MM-DD`. */
  date: string;
  /** Índice inicial de paginación (por defecto 0). */
  start?: number;
  /** Cantidad máxima de registros por página (1 a 100). */
  limit?: number;
}

export interface FlowPaginatedList<T> {
  total: number;
  hasMore: boolean | number;
  data: T[];
}

export type FlowPaymentsList = FlowPaginatedList<FlowPaymentStatus>;

/** Lo que el comercio espera del pago; se compara contra la respuesta de Flow. */
export interface ExpectedPayment {
  commerceOrder?: string;
  amount?: number;
  currency?: string;
}

export type ExpectedPaymentResolver =
  | ExpectedPayment
  | ((payment: FlowPaymentStatus) => ExpectedPayment | Promise<ExpectedPayment>);

export interface VerifyConfirmationOptions extends FlowRequestOptions {
  /** Si se indica, `verifyConfirmation` lanza un error si el pago no coincide. */
  expected?: ExpectedPaymentResolver;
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
 * - un `Request` web (Next.js App Router, Hono, Remix…)
 * - un cuerpo ya parseado (`req.body` de Express con `express.urlencoded()`)
 * - `URLSearchParams` o el cuerpo crudo `application/x-www-form-urlencoded`
 */
export type ConfirmationInput =
  | Request
  | URLSearchParams
  | string
  | { token?: unknown; [key: string]: unknown };

// ---------------------------------------------------------------------------
// Reembolsos (refund/*)
// ---------------------------------------------------------------------------

export type FlowRefundStatusValue =
  | "created"
  | "accepted"
  | "rejected"
  | "refunded"
  | "canceled"
  | (string & {});

export interface CreateRefundParams {
  /** Identificador único de la orden de reembolso en tu comercio. */
  refundCommerceOrder: string;
  /** Email del receptor del reembolso. */
  receiverEmail: string;
  /** Monto a reembolsar. */
  amount: number;
  /** URL donde Flow notificará el resultado del reembolso. */
  urlCallBack: string;
  /** Identificador de comercio de la transacción original. */
  commerceTrxId?: string;
  /** Identificador de Flow de la transacción original. */
  flowTrxId?: string | number;
  /** Parámetros adicionales. */
  extraParams?: FlowParams;
}

export interface FlowRefundStatus {
  token?: string;
  flowRefundOrder: number;
  refundCommerceOrder?: string;
  receiverEmail?: string;
  date: string;
  status: FlowRefundStatusValue;
  amount: number | string;
  fee: number | string;
  commerceTrxId?: string | null;
  flowTrxId?: number | string | null;
}

export interface FlowRefundCallback {
  token: string;
  refund: FlowRefundStatus;
}

// ---------------------------------------------------------------------------
// Clientes (customer/*)
// ---------------------------------------------------------------------------

export interface CreateCustomerParams {
  /** Nombre completo del cliente. */
  name: string;
  /** Correo electrónico del cliente. */
  email: string;
  /** Identificador único del cliente en tu sistema. */
  externalId: string;
  /** Parámetros adicionales. */
  extraParams?: FlowParams;
}

export interface RegisterCustomerParams {
  /** Identificador del cliente en Flow (`customerId`). */
  customerId: string;
  /** URL de retorno donde Flow enviará el token tras registrar la tarjeta. */
  url_return: string;
  /** Parámetros adicionales. */
  extraParams?: FlowParams;
}

export interface RegisterCustomerResponse {
  url: string;
  token: string;
}

export interface RegisterCustomerResult extends RegisterCustomerResponse {
  /** URL lista para redirigir al cliente: `${url}?token=${token}`. */
  redirectUrl: string;
}

export interface ChargeCustomerParams {
  /** Identificador del cliente en Flow (`customerId`). */
  customerId: string;
  /** Monto a cobrar. */
  amount: number;
  /** Descripción del cobro. */
  subject: string;
  /** Identificador único de la orden en tu comercio. */
  commerceOrder: string;
  /** Moneda del cobro (por defecto `"CLP"`). */
  currency?: string;
  /** Datos opcionales (objeto serializado a JSON o string). */
  optionals?: Record<string, unknown> | string;
  /** Parámetros adicionales. */
  extraParams?: FlowParams;
}

export interface FlowCustomer {
  customerId: string;
  created?: string;
  email: string;
  name: string;
  pay_mode?: string | null;
  creditCardType?: string | null;
  last4CardDigits?: string | null;
  externalId: string;
  status: string | number;
  registerDate?: string | null;
}

// ---------------------------------------------------------------------------
// Planes (plans/*)
// ---------------------------------------------------------------------------

export interface CreatePlanParams {
  /** Identificador único del plan (sin espacios). */
  planId: string;
  /** Nombre descriptivo del plan. */
  name: string;
  /** Monto o precio del plan. */
  amount: number;
  /** Frecuencia de cobro: 1 diario, 2 semanal, 3 mensual, 4 anual. */
  interval: FlowPlanInterval;
  /** Moneda del plan (por defecto `"CLP"`). */
  currency?: string;
  /** Cantidad de intervalos entre cobros (por defecto 1). */
  interval_count?: number;
  /** Días de prueba gratuita (por defecto 0). */
  trial_period_days?: number;
  /** Días de tolerancia antes de marcar impago (por defecto 3). */
  days_until_due?: number;
  /** Número total de periodos del plan. */
  periods_number?: number;
  /** URL donde Flow notificará los pagos del plan. */
  urlCallback?: string;
  /** Parámetros adicionales. */
  extraParams?: FlowParams;
}

export interface ListPlansParams {
  start?: number;
  limit?: number;
  filter?: string;
  status?: number;
}

export interface FlowPlan {
  planId: string;
  name: string;
  currency: string;
  amount: number | string;
  interval: FlowPlanInterval;
  interval_count?: number;
  created?: string;
  trial_period_days?: number;
  days_until_due?: number;
  periods_number?: number | null;
  urlCallback?: string | null;
  status?: number;
  public?: number;
}

// ---------------------------------------------------------------------------
// Suscripciones (subscription/*)
// ---------------------------------------------------------------------------

export interface CreateSubscriptionParams {
  /** Identificador del plan. */
  planId: string;
  /** Identificador del cliente en Flow. */
  customerId: string;
  /** Fecha de inicio en formato `YYYY-MM-DD`. */
  subscription_start?: string;
  /** Identificador de cupón de descuento. */
  couponId?: number;
  /** Sobrescribe días de prueba del plan para esta suscripción. */
  trial_period_days?: number;
  /** Sobrescribe número de periodos del plan. */
  periods_number?: number;
  /** Parámetros adicionales. */
  extraParams?: FlowParams;
}

export interface ListSubscriptionsParams {
  planId: string;
  start?: number;
  limit?: number;
  filter?: string;
  status?: number;
}

export interface CancelSubscriptionParams {
  subscriptionId: string;
  /** `true` o `1` cancela al fin del periodo actual; `false` o `0` cancela de inmediato. */
  at_period_end: boolean | 0 | 1;
}

export interface FlowSubscription {
  subscriptionId: string;
  planId: string;
  plan_name?: string;
  customerId: string;
  created?: string;
  subscription_start?: string;
  period_start?: string;
  period_end?: string;
  next_invoice_date?: string | null;
  trial_period_days?: number;
  trial_start?: string | null;
  trial_end?: string | null;
  cancel_at_period_end?: number | boolean;
  cancel_at?: string | null;
  days_until_due?: number;
  status?: number;
  morose?: number;
}
