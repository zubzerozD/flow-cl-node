import { createHmac } from "node:crypto";
import type { FlowParams, FlowParamValue } from "./types.js";

function isPresent(value: FlowParamValue): value is string | number | boolean {
  return value !== undefined && value !== null;
}

/** Quita parámetros `undefined`/`null` y la firma `s`, si viniera. */
function cleanParams(params: FlowParams): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (key === "s" || !isPresent(value)) continue;
    out[key] = String(value);
  }
  return out;
}

/**
 * Firma parámetros según la especificación de Flow:
 * ordena las claves alfabéticamente, concatena `nombre + valor` sin separadores
 * y calcula HMAC-SHA256 (hex) con la secret key. El parámetro `s` se excluye.
 */
export function signParams(params: FlowParams, secretKey: string): string {
  const clean = cleanParams(params);
  const toSign = Object.keys(clean)
    .sort()
    .map((key) => `${key}${clean[key]}`)
    .join("");
  return createHmac("sha256", secretKey).update(toSign, "utf8").digest("hex");
}

/** Agrega `apiKey` y la firma `s` a los parámetros, listos para enviar a Flow. */
export function buildSignedParams(
  params: FlowParams,
  apiKey: string,
  secretKey: string,
): URLSearchParams {
  const clean = cleanParams({ ...params, apiKey });
  const signed = new URLSearchParams(clean);
  signed.set("s", signParams(clean, secretKey));
  return signed;
}
