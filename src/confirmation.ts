import { FlowError } from "./errors.js";
import type { ConfirmationInput, ExpectedPayment, FlowPaymentStatus } from "./types.js";
import { FlowPaymentStatusCode } from "./types.js";

/** Largo máximo razonable para un token de Flow; descarta entradas basura. */
const MAX_TOKEN_LENGTH = 200;

function normalizeToken(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const token = value.trim();
  if (!token || token.length > MAX_TOKEN_LENGTH) return null;
  return token;
}

function isRequest(input: unknown): input is Request {
  return (
    typeof Request !== "undefined" && input instanceof Request
  ) || (
    typeof input === "object" &&
    input !== null &&
    "headers" in input &&
    "method" in input &&
    "url" in input &&
    typeof (input as Request).formData === "function"
  );
}

async function tokenFromRequest(req: Request): Promise<string | null> {
  let fromQuery: string | null = null;
  try {
    fromQuery = new URL(req.url).searchParams.get("token");
  } catch {
    fromQuery = null;
  }

  if (req.method.toUpperCase() === "POST") {
    const contentType = req.headers.get("content-type") ?? "";
    if (
      contentType.includes("application/x-www-form-urlencoded") ||
      contentType.includes("multipart/form-data")
    ) {
      const form = await req.formData().catch(() => null);
      const token = normalizeToken(form?.get("token"));
      if (token) return token;
    } else if (contentType.includes("application/json")) {
      const body = (await req.json().catch(() => null)) as { token?: unknown } | null;
      const token = normalizeToken(body?.token);
      if (token) return token;
    }
  }

  return normalizeToken(fromQuery);
}

/**
 * Extrae el `token` que Flow envía a `urlConfirmation` (POST form-urlencoded)
 * y a `urlReturn`. Devuelve `null` si no hay un token válido.
 *
 * Con un `Request`, lee y **consume** su body: después no se puede volver a leer.
 * Pasa `req.clone()` si lo necesitas de nuevo.
 *
 * Importante: el token por sí solo **no** prueba que el pago esté aprobado.
 * Usa `FlowClient#verifyConfirmation` para consultar el estado a Flow.
 */
export async function extractFlowToken(input: ConfirmationInput): Promise<string | null> {
  if (typeof input === "string") {
    return normalizeToken(new URLSearchParams(input).get("token"));
  }
  if (input instanceof URLSearchParams) {
    return normalizeToken(input.get("token"));
  }
  if (isRequest(input)) {
    return tokenFromRequest(input);
  }
  if (typeof input === "object" && input !== null) {
    return normalizeToken(input.token);
  }
  return null;
}

/** `true` si el pago está pagado (status 2). */
export function isPaid(payment: Pick<FlowPaymentStatus, "status">): boolean {
  return payment.status === FlowPaymentStatusCode.PAID;
}

/** `true` si el pago sigue pendiente (status 1). */
export function isPending(payment: Pick<FlowPaymentStatus, "status">): boolean {
  return payment.status === FlowPaymentStatusCode.PENDING;
}

/** `true` si el pago terminó sin éxito (rechazado o anulado). */
export function isFailed(payment: Pick<FlowPaymentStatus, "status">): boolean {
  return (
    payment.status === FlowPaymentStatusCode.REJECTED ||
    payment.status === FlowPaymentStatusCode.CANCELLED
  );
}

/**
 * Compara el pago de Flow con lo que el comercio esperaba cobrar.
 * Lanza `FlowError("payment_mismatch")` si algún campo indicado no coincide.
 */
export function assertPaymentMatches(
  payment: FlowPaymentStatus,
  expected: ExpectedPayment,
): void {
  const mismatches: string[] = [];
  if (expected.commerceOrder !== undefined && payment.commerceOrder !== expected.commerceOrder) {
    mismatches.push(
      `commerceOrder (esperado ${expected.commerceOrder}, recibido ${payment.commerceOrder})`,
    );
  }
  if (expected.amount !== undefined && Number(payment.amount) !== expected.amount) {
    mismatches.push(`amount (esperado ${expected.amount}, recibido ${payment.amount})`);
  }
  if (
    expected.currency !== undefined &&
    payment.currency?.toUpperCase() !== expected.currency.toUpperCase()
  ) {
    mismatches.push(`currency (esperado ${expected.currency}, recibido ${payment.currency})`);
  }
  if (mismatches.length > 0) {
    throw new FlowError(
      "payment_mismatch",
      `El pago de Flow no coincide con lo esperado: ${mismatches.join("; ")}`,
    );
  }
}
