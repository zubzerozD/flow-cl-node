import { vi } from "vitest";
import { FlowClient } from "../src/index.js";
import type { FlowClientOptions } from "../src/index.js";

/** Credenciales ficticias, solo para tests. */
export const TEST_API_KEY = "test-api-key";
export const TEST_SECRET_KEY = "test-secret-key";

export interface RecordedCall {
  url: string;
  init: RequestInit | undefined;
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** Crea un cliente con `fetch` mockeado que devuelve las respuestas en orden. */
export function mockClient(
  responses: Array<Response | (() => Response | Promise<Response>)>,
  options: Partial<FlowClientOptions> = {},
) {
  const calls: RecordedCall[] = [];
  let i = 0;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const next = responses[i++];
    if (!next) throw new Error("fetch llamado más veces de lo esperado");
    return typeof next === "function" ? next() : next;
  });
  const client = new FlowClient({
    apiKey: TEST_API_KEY,
    secretKey: TEST_SECRET_KEY,
    fetch: fetchMock,
    ...options,
  });
  return { client, calls, fetchMock };
}

export const samplePaidStatus = {
  flowOrder: 123456,
  commerceOrder: "order-001",
  requestDate: "2026-01-15 10:00:00",
  status: 2,
  subject: "Plan mensual",
  currency: "CLP",
  amount: 9990,
  payer: "pagador@example.com",
  optional: null,
  pending_info: { media: "", date: "" },
  paymentData: {
    date: "2026-01-15 10:01:00",
    media: "Webpay",
    conversionDate: null,
    conversionRate: null,
    amount: 9990,
    currency: "CLP",
    fee: 350,
    balance: 9640,
    transferDate: null,
  },
  merchantId: null,
} as const;
