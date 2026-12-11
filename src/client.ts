import { assertPaymentMatches, extractFlowToken, isPaid } from "./confirmation.js";
import { FlowApiError, FlowError } from "./errors.js";
import { FlowCustomersResource } from "./resources/customers.js";
import { FlowPlansResource } from "./resources/plans.js";
import { FlowRefundsResource } from "./resources/refunds.js";
import { FlowSubscriptionsResource } from "./resources/subscriptions.js";
import { buildSignedParams } from "./signature.js";
import type {
  ConfirmationInput,
  CreateEmailPaymentParams,
  CreatePaymentParams,
  CreatePaymentResult,
  FetchLike,
  FlowClientOptions,
  FlowConfirmation,
  FlowCreatePaymentResponse,
  FlowEnvironment,
  FlowParams,
  FlowPaymentsList,
  FlowPaymentStatus,
  FlowPaymentStatusExtended,
  FlowRequestOptions,
  GetPaymentsParams,
  VerifyConfirmationOptions,
} from "./types.js";
import { FLOW_API_URLS, FLOW_CLIENT_VERSION, FLOW_PAYMENT_METHOD_ALL } from "./types.js";
import {
  mergeDefinedParams,
  requireDateYmd,
  requireHttpUrl,
  requireNonEmpty,
  requireNonNegativeInt,
  requirePositiveAmount,
  requirePositiveInt,
  serializeOptional,
} from "./validation.js";

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_RETRY_DELAY_MS = 300;
const MAX_RETRY_AFTER_MS = 30_000;

const retryAfterByError = new WeakMap<FlowApiError, number>();

export type HttpMethod = "GET" | "POST";

function parseRetryAfterMs(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const seconds = Number(headerValue.trim());
  if (!Number.isFinite(seconds) || seconds <= 0) return undefined;
  return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
}

function createRequestSignal(
  timeoutMs: number,
  externalSignal?: AbortSignal,
): { signal: AbortSignal; isTimedOut: () => boolean; cleanup: () => void } {
  if (!externalSignal) {
    return {
      signal: AbortSignal.timeout(timeoutMs),
      isTimedOut: () => false,
      cleanup: () => {},
    };
  }

  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort(externalSignal.reason);
  };

  if (externalSignal.aborted) {
    onExternalAbort();
    return {
      signal: controller.signal,
      isTimedOut: () => false,
      cleanup: () => {},
    };
  }

  externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException("The operation timed out.", "TimeoutError"));
  }, timeoutMs);

  return {
    signal: controller.signal,
    isTimedOut: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal.removeEventListener("abort", onExternalAbort);
    },
  };
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(
      new FlowError("aborted", "La petición a Flow fue cancelada.", { cause: signal.reason }),
    );
  }
  if (ms <= 0) return Promise.resolve();

  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(
        new FlowError("aborted", "La petición a Flow fue cancelada.", { cause: signal?.reason }),
      );
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Cliente de la API REST v3 de Flow.cl.
 *
 * ```ts
 * const flow = new FlowClient({
 *   apiKey: process.env.FLOW_API_KEY!,
 *   secretKey: process.env.FLOW_SECRET_KEY!,
 *   environment: "production",
 * });
 * ```
 */
export class FlowClient {
  readonly environment: FlowEnvironment;
  readonly baseUrl: string;
  readonly refunds: FlowRefundsResource;
  readonly customers: FlowCustomersResource;
  readonly plans: FlowPlansResource;
  readonly subscriptions: FlowSubscriptionsResource;
  readonly #apiKey: string;
  readonly #secretKey: string;
  readonly #fetch: FetchLike;
  readonly #timeoutMs: number;
  readonly #retries: number;
  readonly #retryDelayMs: number;
  readonly #userAgent: string | undefined;

  constructor(options: FlowClientOptions) {
    if (!options || typeof options !== "object") {
      throw new FlowError("invalid_config", "Debes pasar las opciones del cliente de Flow.");
    }
    const apiKey = options.apiKey?.trim();
    const secretKey = options.secretKey?.trim();
    if (!apiKey || !secretKey) {
      throw new FlowError("invalid_config", "Faltan apiKey o secretKey de Flow.");
    }
    const environment = options.environment ?? "sandbox";
    if (environment !== "sandbox" && environment !== "production") {
      throw new FlowError(
        "invalid_config",
        `environment inválido: "${String(environment)}". Usa "sandbox" o "production".`,
      );
    }
    const fetchImpl = options.fetch ?? (globalThis.fetch as FetchLike | undefined);
    if (typeof fetchImpl !== "function") {
      throw new FlowError(
        "invalid_config",
        "No hay fetch disponible. Usa Node 18+ o pasa la opción `fetch`.",
      );
    }
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new FlowError("invalid_config", "timeoutMs debe ser un número positivo.");
    }
    const retries = options.retries ?? 0;
    if (!Number.isInteger(retries) || retries < 0) {
      throw new FlowError("invalid_config", "retries debe ser un entero mayor o igual a 0.");
    }
    const retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
    if (!Number.isFinite(retryDelayMs) || retryDelayMs <= 0) {
      throw new FlowError("invalid_config", "retryDelayMs debe ser un número positivo.");
    }

    this.environment = environment;
    this.baseUrl = (options.baseUrl?.trim() || FLOW_API_URLS[environment]).replace(/\/+$/, "");
    this.#apiKey = apiKey;
    this.#secretKey = secretKey;
    this.#fetch = fetchImpl;
    this.#timeoutMs = timeoutMs;
    this.#retries = retries;
    this.#retryDelayMs = retryDelayMs;
    this.#userAgent =
      options.userAgent === false
        ? undefined
        : typeof options.userAgent === "string"
          ? options.userAgent.trim() || undefined
          : `flow-cl-node/${FLOW_CLIENT_VERSION}`;

    this.refunds = new FlowRefundsResource(this);
    this.customers = new FlowCustomersResource(this);
    this.plans = new FlowPlansResource(this);
    this.subscriptions = new FlowSubscriptionsResource(this);
  }

  /**
   * Llamada firmada genérica a cualquier endpoint de Flow, por si necesitas uno
   * que esta librería aún no envuelve.
   */
  async request<T>(
    method: HttpMethod,
    endpoint: string,
    params: FlowParams = {},
    options: FlowRequestOptions = {},
  ): Promise<T> {
    const path = endpoint.replace(/^\/+/, "");
    const timeoutMs = options.timeoutMs ?? this.#timeoutMs;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new FlowError("invalid_params", '"timeoutMs" debe ser un número positivo.');
    }
    const configuredRetries = options.retries ?? this.#retries;
    if (!Number.isInteger(configuredRetries) || configuredRetries < 0) {
      throw new FlowError("invalid_params", '"retries" debe ser un entero mayor o igual a 0.');
    }

    if (options.signal?.aborted) {
      throw new FlowError("aborted", `La petición a Flow (${path}) fue cancelada.`, {
        cause: options.signal.reason,
      });
    }

    const signed = buildSignedParams(params, this.#apiKey, this.#secretKey);
    const url = method === "GET" ? `${this.baseUrl}/${path}?${signed}` : `${this.baseUrl}/${path}`;
    // Solo las lecturas (GET) son idempotentes para reintentar automáticamente.
    const maxRetries = method === "GET" ? configuredRetries : 0;

    for (let attempt = 0; ; attempt++) {
      try {
        return await this.#attemptRequest<T>(
          method,
          path,
          url,
          signed,
          timeoutMs,
          options.signal,
        );
      } catch (err) {
        if (options.signal?.aborted) {
          throw new FlowError("aborted", `La petición a Flow (${path}) fue cancelada.`, {
            cause: options.signal.reason ?? err,
          });
        }
        if (attempt < maxRetries && err instanceof FlowError && err.isRetryable) {
          const retryAfter = err instanceof FlowApiError ? retryAfterByError.get(err) : undefined;
          const delayMs = retryAfter ?? this.#retryDelayMs * 2 ** attempt;
          await sleepAbortable(delayMs, options.signal);
          continue;
        }
        throw err;
      }
    }
  }

  async #attemptRequest<T>(
    method: HttpMethod,
    path: string,
    url: string,
    signed: URLSearchParams,
    timeoutMs: number,
    externalSignal?: AbortSignal,
  ): Promise<T> {
    const { signal, isTimedOut, cleanup } = createRequestSignal(timeoutMs, externalSignal);
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.#userAgent) {
      headers["User-Agent"] = this.#userAgent;
    }

    const init: RequestInit = { method, signal, headers };
    if (method === "POST") {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
      init.body = signed.toString();
    }

    let res: Response;
    let text: string;
    try {
      res = await this.#fetch(url, init);
      text = await res.text();
    } catch (err) {
      if (externalSignal?.aborted && !isTimedOut()) {
        throw new FlowError("aborted", `La petición a Flow (${path}) fue cancelada.`, {
          cause: err,
        });
      }
      const isTimeout =
        isTimedOut() ||
        (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError"));
      throw new FlowError(
        isTimeout ? "timeout" : "network_error",
        isTimeout
          ? `Flow ${path} no respondió en ${timeoutMs} ms.`
          : `No se pudo contactar a Flow (${path}).`,
        { cause: err },
      );
    } finally {
      cleanup();
    }

    let body: unknown = null;
    let parsed = false;
    if (text) {
      try {
        body = JSON.parse(text);
        parsed = true;
      } catch {
        body = text;
      }
    }

    if (!res.ok) {
      const obj = parsed && body && typeof body === "object" ? (body as Record<string, unknown>) : null;
      const message =
        obj && "message" in obj ? String(obj.message) : text.slice(0, 200) || res.statusText;
      const flowCode =
        obj && (typeof obj.code === "number" || typeof obj.code === "string")
          ? obj.code
          : undefined;
      const apiError = new FlowApiError({
        status: res.status,
        endpoint: path,
        message,
        flowCode,
        body,
        hint: this.#credentialsHint(res.status, message),
      });
      const retryAfterMs = parseRetryAfterMs(res.headers.get("retry-after"));
      if (retryAfterMs !== undefined) {
        retryAfterByError.set(apiError, retryAfterMs);
      }
      throw apiError;
    }

    if (!parsed) {
      throw new FlowError("invalid_response", `Flow ${path} devolvió una respuesta que no es JSON.`);
    }
    return body as T;
  }

  /**
   * Las keys de sandbox y de producción son distintas: usar unas contra el otro
   * ambiente produce un 401 "apiKey not found". Devuelve una pista en ese caso.
   */
  #credentialsHint(status: number, message: string): string | undefined {
    const looksLikeKeyError = /api\s*key|apikey|secret|signature|firma/i.test(message);
    if (status !== 401 && !(status === 400 && looksLikeKeyError)) return undefined;
    const other = this.environment === "sandbox" ? "production" : "sandbox";
    return (
      `¿Coincide el environment con tus keys? El cliente apunta a "${this.environment}" (${this.baseUrl}). ` +
      `Si tus keys son de ${other}, usa environment: "${other}".`
    );
  }

  #extractPaymentResult(
    data: FlowCreatePaymentResponse,
    errorMessage: string,
  ): CreatePaymentResult {
    if (!data || typeof data.url !== "string" || typeof data.token !== "string") {
      throw new FlowError("invalid_response", errorMessage);
    }
    return {
      url: data.url,
      token: data.token,
      flowOrder: data.flowOrder,
      redirectUrl: `${data.url}?token=${encodeURIComponent(data.token)}`,
    };
  }

  /**
   * Crea una orden de pago (`payment/create`). Redirige al pagador a `redirectUrl`.
   */
  async createPayment(
    params: CreatePaymentParams,
    options?: FlowRequestOptions,
  ): Promise<CreatePaymentResult> {
    const commerceOrder = requireNonEmpty("commerceOrder", params.commerceOrder);
    const subject = requireNonEmpty("subject", params.subject);
    const email = requireNonEmpty("email", params.email);
    const urlConfirmation = requireHttpUrl("urlConfirmation", params.urlConfirmation);
    const urlReturn = requireHttpUrl("urlReturn", params.urlReturn);
    const currency =
      params.currency !== undefined
        ? requireNonEmpty("currency", params.currency).toUpperCase()
        : "CLP";
    const amount = requirePositiveAmount(params.amount, currency);
    const timeout =
      params.timeout !== undefined ? requirePositiveInt("timeout", params.timeout) : undefined;

    const body = mergeDefinedParams(params.extraParams, {
      commerceOrder,
      subject,
      currency,
      amount,
      email,
      paymentMethod: params.paymentMethod ?? FLOW_PAYMENT_METHOD_ALL,
      urlConfirmation,
      urlReturn,
      timeout,
      merchantId: params.merchantId,
      payment_currency: params.payment_currency,
      optional: serializeOptional(params.optional),
    });

    const data = await this.request<FlowCreatePaymentResponse>(
      "POST",
      "payment/create",
      body,
      options,
    );
    return this.#extractPaymentResult(data, "Flow no devolvió url/token al crear el pago.");
  }

  /**
   * Crea un cobro y envía un correo al pagador con el enlace de pago (`payment/createEmail`).
   */
  async createEmailPayment(
    params: CreateEmailPaymentParams,
    options?: FlowRequestOptions,
  ): Promise<CreatePaymentResult> {
    const commerceOrder = requireNonEmpty("commerceOrder", params.commerceOrder);
    const subject = requireNonEmpty("subject", params.subject);
    const email = requireNonEmpty("email", params.email);
    const urlConfirmation = requireHttpUrl("urlConfirmation", params.urlConfirmation);
    const urlReturn = requireHttpUrl("urlReturn", params.urlReturn);
    const currency =
      params.currency !== undefined
        ? requireNonEmpty("currency", params.currency).toUpperCase()
        : "CLP";
    const amount = requirePositiveAmount(params.amount, currency);

    const forward_days =
      params.forward_days !== undefined
        ? requireNonNegativeInt("forward_days", params.forward_days)
        : undefined;
    const forward_times =
      params.forward_times !== undefined
        ? requirePositiveInt("forward_times", params.forward_times)
        : undefined;
    const timeout =
      params.timeout !== undefined ? requirePositiveInt("timeout", params.timeout) : undefined;
    const checkout_timeout =
      params.checkout_timeout !== undefined
        ? requirePositiveInt("checkout_timeout", params.checkout_timeout)
        : undefined;

    const body = mergeDefinedParams(params.extraParams, {
      commerceOrder,
      subject,
      currency,
      amount,
      email,
      payerName: params.payerName,
      paymentMethods: params.paymentMethod,
      urlConfirmation,
      urlReturn,
      validity: params.validity,
      forward_days,
      forward_times,
      timeout,
      checkout_timeout,
      merchantId: params.merchantId,
      payment_currency: params.payment_currency,
      optional: serializeOptional(params.optional),
    });

    const data = await this.request<FlowCreatePaymentResponse>(
      "POST",
      "payment/createEmail",
      body,
      options,
    );
    return this.#extractPaymentResult(
      data,
      "Flow no devolvió url/token al crear el cobro por correo.",
    );
  }

  /** Estado de un pago por su token (`payment/getStatus`). */
  async getPaymentStatus(
    token: string,
    options?: FlowRequestOptions,
  ): Promise<FlowPaymentStatus> {
    return this.request<FlowPaymentStatus>(
      "GET",
      "payment/getStatus",
      { token: requireNonEmpty("token", token) },
      options,
    );
  }

  /** Estado extendido de un pago por su token (`payment/getStatusExtended`). */
  async getPaymentStatusExtended(
    token: string,
    options?: FlowRequestOptions,
  ): Promise<FlowPaymentStatusExtended> {
    return this.request<FlowPaymentStatusExtended>(
      "GET",
      "payment/getStatusExtended",
      { token: requireNonEmpty("token", token) },
      options,
    );
  }

  /** Estado de un pago por tu `commerceOrder` (`payment/getStatusByCommerceId`). */
  async getPaymentStatusByCommerceOrder(
    commerceOrder: string,
    options?: FlowRequestOptions,
  ): Promise<FlowPaymentStatus> {
    return this.request<FlowPaymentStatus>(
      "GET",
      "payment/getStatusByCommerceId",
      { commerceId: requireNonEmpty("commerceOrder", commerceOrder) },
      options,
    );
  }

  /** Estado de un pago por el número de orden de Flow (`payment/getStatusByFlowOrder`). */
  async getPaymentStatusByFlowOrder(
    flowOrder: number,
    options?: FlowRequestOptions,
  ): Promise<FlowPaymentStatus> {
    return this.request<FlowPaymentStatus>(
      "GET",
      "payment/getStatusByFlowOrder",
      { flowOrder: requirePositiveInt("flowOrder", flowOrder) },
      options,
    );
  }

  /** Lista paginada de pagos recibidos en una fecha (`payment/getPayments`). */
  async getPayments(
    params: GetPaymentsParams,
    options?: FlowRequestOptions,
  ): Promise<FlowPaymentsList> {
    const date = requireDateYmd("date", params.date);
    const start =
      params.start !== undefined ? requireNonNegativeInt("start", params.start) : undefined;
    let limit: number | undefined;
    if (params.limit !== undefined) {
      limit = requirePositiveInt("limit", params.limit);
      if (limit > 100) {
        throw new FlowError("invalid_params", '"limit" debe estar entre 1 y 100.');
      }
    }
    return this.request<FlowPaymentsList>(
      "GET",
      "payment/getPayments",
      { date, start, limit },
      options,
    );
  }

  /**
   * Verifica una confirmación de Flow (`urlConfirmation`) o un retorno (`urlReturn`).
   *
   * Flow solo envía un `token`, sin firma. Por eso no se confía en el cuerpo:
   * se extrae el token y se consulta el estado real con una llamada firmada.
   * Haz idempotente tu acreditación usando `payment.flowOrder` o `commerceOrder`.
   */
  async verifyConfirmation(
    input: ConfirmationInput,
    options: VerifyConfirmationOptions = {},
  ): Promise<FlowConfirmation> {
    const { expected, ...requestOptions } = options;
    const token = await extractFlowToken(input);
    if (!token) {
      throw new FlowError("missing_token", "La confirmación de Flow no trae un token válido.");
    }
    const payment = await this.getPaymentStatus(token, requestOptions);
    if (expected !== undefined) {
      const expectedValues = typeof expected === "function" ? await expected(payment) : expected;
      assertPaymentMatches(payment, expectedValues);
    }
    return { token, payment, paid: isPaid(payment) };
  }
}
