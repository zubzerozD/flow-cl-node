/** Error base de la librería. `code` permite distinguir casos sin parsear mensajes. */
export class FlowError extends Error {
  readonly code: FlowErrorCode;

  constructor(code: FlowErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "FlowError";
    this.code = code;
  }
  /** Indica si el error suele ser transitorio y admite reintento seguro en lecturas. */
  get isRetryable(): boolean {
    return this.code === "network_error" || this.code === "timeout";
  }
}

export type FlowErrorCode =
  | "invalid_config"
  | "invalid_params"
  | "network_error"
  | "timeout"
  | "aborted"
  | "invalid_response"
  | "api_error"
  | "missing_token"
  | "payment_mismatch";

/** Flow respondió con un status HTTP distinto de 2xx. */
export class FlowApiError extends FlowError {
  /** Status HTTP. */
  readonly status: number;
  /** Endpoint llamado, p. ej. `payment/create`. */
  readonly endpoint: string;
  /** Código de error de Flow (campo `code` del cuerpo), si vino. */
  readonly flowCode: number | string | undefined;
  /** Cuerpo de la respuesta (JSON parseado o texto). */
  readonly body: unknown;
  /** Pista para resolver el error (p. ej. environment que no coincide con las keys), si aplica. */
  readonly hint: string | undefined;

  constructor(params: {
    status: number;
    endpoint: string;
    message: string;
    flowCode?: number | string | undefined;
    body: unknown;
    hint?: string | undefined;
  }) {
    const base = `Flow ${params.endpoint} respondió ${params.status}: ${params.message}`;
    super("api_error", params.hint ? `${base}. ${params.hint}` : base);
    this.name = "FlowApiError";
    this.status = params.status;
    this.endpoint = params.endpoint;
    this.flowCode = params.flowCode;
    this.body = params.body;
    this.hint = params.hint;
  }

  /** Los estados 429 y 5xx son transitorios y admiten reintento en lecturas. */
  override get isRetryable(): boolean {
    return this.status === 429 || this.status >= 500;
  }
}
