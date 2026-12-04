import { assertPaymentMatches, extractFlowToken, isPaid } from "./confirmation.js";
import { FlowApiError, FlowError } from "./errors.js";
import { buildSignedParams } from "./signature.js";
import type {
  ConfirmationInput,
  CreatePaymentParams,
  CreatePaymentResult,
  FetchLike,
  FlowClientOptions,
  FlowConfirmation,
  FlowCreatePaymentResponse,
  FlowEnvironment,
  FlowParams,
  FlowPaymentStatus,
  VerifyConfirmationOptions,
} from "./types.js";
import { FLOW_API_URLS, FLOW_PAYMENT_METHOD_ALL } from "./types.js";

const DEFAULT_TIMEOUT_MS = 15_000;

export type HttpMethod = "GET" | "POST";

function requireNonEmpty(name: string, value: unknown): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new FlowError("invalid_params", `"${name}" es obligatorio y debe ser un string no vacío.`);
  }
  return value.trim();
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
  readonly #apiKey: string;
  readonly #secretKey: string;
  readonly #fetch: FetchLike;
  readonly #timeoutMs: number;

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

    this.environment = environment;
    this.baseUrl = (options.baseUrl?.trim() || FLOW_API_URLS[environment]).replace(/\/+$/, "");
    this.#apiKey = apiKey;
    this.#secretKey = secretKey;
    this.#fetch = fetchImpl;
    this.#timeoutMs = timeoutMs;
  }

  /**
   * Llamada firmada genérica a cualquier endpoint de Flow, por si necesitas uno
   * que esta librería aún no envuelve (p. ej. `refund/create`, `customer/get`).
   */
  async request<T>(method: HttpMethod, endpoint: string, params: FlowParams = {}): Promise<T> {
    const path = endpoint.replace(/^\/+/, "");
    const signed = buildSignedParams(params, this.#apiKey, this.#secretKey);
    const url = method === "GET" ? `${this.baseUrl}/${path}?${signed}` : `${this.baseUrl}/${path}`;

    const init: RequestInit = {
      method,
      signal: AbortSignal.timeout(this.#timeoutMs),
      headers: { Accept: "application/json" },
    };
    if (method === "POST") {
      init.headers = {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      };
      init.body = signed.toString();
    }

    let res: Response;
    try {
      res = await this.#fetch(url, init);
    } catch (err) {
      const isTimeout =
        err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      throw new FlowError(
        isTimeout ? "timeout" : "network_error",
        isTimeout
          ? `Flow ${path} no respondió en ${this.#timeoutMs} ms.`
          : `No se pudo contactar a Flow (${path}).`,
        { cause: err },
      );
    }

    const text = await res.text();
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
      throw new FlowApiError({
        status: res.status,
        endpoint: path,
        message,
        flowCode,
        body,
        hint: this.#credentialsHint(res.status, message),
      });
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

  /**
   * Crea una orden de pago (`payment/create`). Redirige al pagador a `redirectUrl`.
   */
  async createPayment(params: CreatePaymentParams): Promise<CreatePaymentResult> {
    const commerceOrder = requireNonEmpty("commerceOrder", params.commerceOrder);
    const subject = requireNonEmpty("subject", params.subject);
    const email = requireNonEmpty("email", params.email);
    const urlConfirmation = requireNonEmpty("urlConfirmation", params.urlConfirmation);
    const urlReturn = requireNonEmpty("urlReturn", params.urlReturn);
    const currency = (params.currency ?? "CLP").trim().toUpperCase();

    if (!Number.isFinite(params.amount) || params.amount <= 0) {
      throw new FlowError("invalid_params", '"amount" debe ser un número mayor que 0.');
    }
    if (currency === "CLP" && !Number.isInteger(params.amount)) {
      throw new FlowError("invalid_params", '"amount" en CLP debe ser un entero.');
    }
    if (params.timeout !== undefined && (!Number.isInteger(params.timeout) || params.timeout <= 0)) {
      throw new FlowError("invalid_params", '"timeout" debe ser un entero positivo (segundos).');
    }

    const body: FlowParams = {
      ...params.extraParams,
      commerceOrder,
      subject,
      currency,
      amount: params.amount,
      email,
      paymentMethod: params.paymentMethod ?? FLOW_PAYMENT_METHOD_ALL,
      urlConfirmation,
      urlReturn,
      timeout: params.timeout,
      merchantId: params.merchantId,
      payment_currency: params.payment_currency,
      optional:
        params.optional === undefined
          ? undefined
          : typeof params.optional === "string"
            ? params.optional
            : JSON.stringify(params.optional),
    };

    const data = await this.request<FlowCreatePaymentResponse>("POST", "payment/create", body);
    if (!data || typeof data.url !== "string" || typeof data.token !== "string") {
      throw new FlowError("invalid_response", "Flow no devolvió url/token al crear el pago.");
    }
    return {
      url: data.url,
      token: data.token,
      flowOrder: data.flowOrder,
      redirectUrl: `${data.url}?token=${encodeURIComponent(data.token)}`,
    };
  }

  /** Estado de un pago por su token (`payment/getStatus`). */
  async getPaymentStatus(token: string): Promise<FlowPaymentStatus> {
    return this.request<FlowPaymentStatus>("GET", "payment/getStatus", {
      token: requireNonEmpty("token", token),
    });
  }

  /** Estado de un pago por tu `commerceOrder` (`payment/getStatusByCommerceId`). */
  async getPaymentStatusByCommerceOrder(commerceOrder: string): Promise<FlowPaymentStatus> {
    return this.request<FlowPaymentStatus>("GET", "payment/getStatusByCommerceId", {
      commerceId: requireNonEmpty("commerceOrder", commerceOrder),
    });
  }

  /** Estado de un pago por el número de orden de Flow (`payment/getStatusByFlowOrder`). */
  async getPaymentStatusByFlowOrder(flowOrder: number): Promise<FlowPaymentStatus> {
    if (!Number.isInteger(flowOrder) || flowOrder <= 0) {
      throw new FlowError("invalid_params", '"flowOrder" debe ser un entero positivo.');
    }
    return this.request<FlowPaymentStatus>("GET", "payment/getStatusByFlowOrder", { flowOrder });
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
    const token = await extractFlowToken(input);
    if (!token) {
      throw new FlowError("missing_token", "La confirmación de Flow no trae un token válido.");
    }
    const payment = await this.getPaymentStatus(token);
    if (options.expected) assertPaymentMatches(payment, options.expected);
    return { token, payment, paid: isPaid(payment) };
  }
}
