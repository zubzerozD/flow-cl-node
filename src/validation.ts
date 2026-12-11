import { FlowError } from "./errors.js";
import type { FlowParams } from "./types.js";

const DATE_YMD_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export function requireNonEmpty(name: string, value: unknown): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new FlowError("invalid_params", `"${name}" es obligatorio y debe ser un string no vacío.`);
  }
  return value.trim();
}

export function requireHttpUrl(name: string, value: unknown): string {
  const raw = requireNonEmpty(name, value);
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new FlowError("invalid_params", `"${name}" debe ser una URL válida (http o https).`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new FlowError("invalid_params", `"${name}" debe usar protocolo http o https.`);
  }
  return raw;
}

export function requirePositiveAmount(amount: unknown, currency: string): number {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
    throw new FlowError("invalid_params", '"amount" debe ser un número mayor que 0.');
  }
  if (currency === "CLP" && !Number.isInteger(amount)) {
    throw new FlowError("invalid_params", '"amount" en CLP debe ser un entero.');
  }
  return amount;
}

export function requirePositiveInt(name: string, value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new FlowError("invalid_params", `"${name}" debe ser un entero positivo.`);
  }
  return value;
}

export function requireNonNegativeInt(name: string, value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new FlowError("invalid_params", `"${name}" debe ser un entero mayor o igual a 0.`);
  }
  return value;
}

export function requireDateYmd(name: string, value: unknown): string {
  const raw = requireNonEmpty(name, value);
  const match = DATE_YMD_REGEX.exec(raw);
  if (!match) {
    throw new FlowError("invalid_params", `"${name}" debe tener formato YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() + 1 !== month ||
    utc.getUTCDate() !== day
  ) {
    throw new FlowError("invalid_params", `"${name}" no representa una fecha válida (${raw}).`);
  }
  return raw;
}

export function serializeOptional(
  value: Record<string, unknown> | string | undefined,
): string | undefined {
  if (value === undefined) return undefined;
  return typeof value === "string" ? value : JSON.stringify(value);
}

/**
 * Combina `extraParams` con los parámetros explícitos del método, omitiendo
 * claves explícitas cuyo valor sea `undefined` para no pisar `extraParams`.
 */
export function mergeDefinedParams(
  extraParams: FlowParams | undefined,
  explicit: FlowParams,
): FlowParams {
  const merged: FlowParams = { ...extraParams };
  for (const [key, value] of Object.entries(explicit)) {
    if (value !== undefined) {
      merged[key] = value;
    }
  }
  return merged;
}
