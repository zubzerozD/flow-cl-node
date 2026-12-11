import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  FLOW_API_URLS,
  FLOW_CLIENT_VERSION,
  FlowApiError,
  FlowClient,
  FlowError,
  signParams,
} from "../src/index.js";
import { TEST_SECRET_KEY, jsonResponse, mockClient, samplePaidStatus } from "./helpers.js";

function bodyParams(init: RequestInit | undefined): URLSearchParams {
  return new URLSearchParams(String(init?.body ?? ""));
}

function expectValidSignature(params: URLSearchParams) {
  const obj = Object.fromEntries(params.entries());
  const { s, ...rest } = obj;
  expect(s).toBe(signParams(rest, TEST_SECRET_KEY));
}

describe("FlowClient: configuración", () => {
  it("usa sandbox por defecto", () => {
    const client = new FlowClient({ apiKey: "k", secretKey: "s", fetch: async () => jsonResponse({}) });
    expect(client.environment).toBe("sandbox");
    expect(client.baseUrl).toBe(FLOW_API_URLS.sandbox);
  });

  it("usa la URL de producción", () => {
    const client = new FlowClient({
      apiKey: "k",
      secretKey: "s",
      environment: "production",
      fetch: async () => jsonResponse({}),
    });
    expect(client.baseUrl).toBe("https://www.flow.cl/api");
  });

  it("baseUrl tiene prioridad y se le quitan los / finales", () => {
    const client = new FlowClient({
      apiKey: "k",
      secretKey: "s",
      baseUrl: "https://proxy.example.com/flow///",
      fetch: async () => jsonResponse({}),
    });
    expect(client.baseUrl).toBe("https://proxy.example.com/flow");
  });

  it("exige apiKey y secretKey", () => {
    expect(() => new FlowClient({ apiKey: "", secretKey: "s" })).toThrow(FlowError);
    expect(() => new FlowClient({ apiKey: "k", secretKey: "  " })).toThrow(/apiKey o secretKey/);
  });

  it("rechaza un environment inválido", () => {
    expect(
      () =>
        new FlowClient({
          apiKey: "k",
          secretKey: "s",
          environment: "staging" as never,
        }),
    ).toThrow(/environment inválido/);
  });
});

describe("createPayment", () => {
  const baseParams = {
    commerceOrder: "order-001",
    subject: "Plan mensual",
    amount: 9990,
    email: "pagador@example.com",
    urlConfirmation: "https://example.com/api/flow/confirm",
    urlReturn: "https://example.com/api/flow/return",
  };

  it("hace POST firmado a payment/create y arma redirectUrl", async () => {
    const { client, calls } = mockClient([
      jsonResponse({ url: "https://sandbox.flow.cl/app/web/pay.php", token: "TOK+1", flowOrder: 42 }),
    ]);

    const result = await client.createPayment(baseParams);

    expect(result).toEqual({
      url: "https://sandbox.flow.cl/app/web/pay.php",
      token: "TOK+1",
      flowOrder: 42,
      redirectUrl: "https://sandbox.flow.cl/app/web/pay.php?token=TOK%2B1",
    });

    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    expect(call.url).toBe("https://sandbox.flow.cl/api/payment/create");
    expect(call.init?.method).toBe("POST");
    expect((call.init?.headers as Record<string, string>)["Content-Type"]).toBe(
      "application/x-www-form-urlencoded",
    );

    const params = bodyParams(call.init);
    expect(params.get("apiKey")).toBe("test-api-key");
    expect(params.get("commerceOrder")).toBe("order-001");
    expect(params.get("amount")).toBe("9990");
    expect(params.get("currency")).toBe("CLP");
    expect(params.get("paymentMethod")).toBe("9");
    expect(params.has("timeout")).toBe(false);
    expect(params.has("optional")).toBe(false);
    expectValidSignature(params);
  });

  it("serializa optional como JSON e incluye timeout y extraParams", async () => {
    const { client, calls } = mockClient([
      jsonResponse({ url: "https://x/pay", token: "t", flowOrder: 1 }),
    ]);

    await client.createPayment({
      ...baseParams,
      optional: { plan: "pro", seats: 3 },
      timeout: 900,
      paymentMethod: 1,
      extraParams: { forward_days_after: 2 },
    });

    const params = bodyParams(calls[0]!.init);
    expect(params.get("optional")).toBe('{"plan":"pro","seats":3}');
    expect(params.get("timeout")).toBe("900");
    expect(params.get("paymentMethod")).toBe("1");
    expect(params.get("forward_days_after")).toBe("2");
    expectValidSignature(params);
  });

  it.each([
    [{ amount: 0 }, /amount/],
    [{ amount: -5 }, /amount/],
    [{ amount: 10.5 }, /entero/],
    [{ commerceOrder: "" }, /commerceOrder/],
    [{ email: " " }, /email/],
    [{ urlConfirmation: "" }, /urlConfirmation/],
    [{ timeout: 1.5 }, /timeout/],
    [{ urlConfirmation: "not-a-url" }, /urlConfirmation/],
    [{ urlReturn: "ftp://example.com/return" }, /urlReturn/],
  ])("valida parámetros antes de llamar a Flow (%o)", async (override, message) => {
    const { client, fetchMock } = mockClient([]);
    await expect(client.createPayment({ ...baseParams, ...override })).rejects.toThrow(message);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("permite decimales en monedas distintas de CLP", async () => {
    const { client, calls } = mockClient([jsonResponse({ url: "https://x", token: "t", flowOrder: 1 })]);
    await client.createPayment({ ...baseParams, currency: "usd", amount: 10.5 });
    const params = bodyParams(calls[0]!.init);
    expect(params.get("currency")).toBe("USD");
    expect(params.get("amount")).toBe("10.5");
  });

  it("lanza FlowApiError con el mensaje y código de Flow", async () => {
    const { client } = mockClient([
      jsonResponse({ code: 1620, message: "The commerceOrder already exists" }, 400),
    ]);
    const err = await client.createPayment(baseParams).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FlowApiError);
    expect(err).toBeInstanceOf(FlowError);
    const apiErr = err as FlowApiError;
    expect(apiErr.status).toBe(400);
    expect(apiErr.flowCode).toBe(1620);
    expect(apiErr.endpoint).toBe("payment/create");
    expect(apiErr.code).toBe("api_error");
    expect(apiErr.message).toContain("The commerceOrder already exists");
  });

  it("agrega una pista de environment en un 401 de apiKey", async () => {
    const { client } = mockClient([jsonResponse({ code: 108, message: "apiKey not found" }, 401)]);
    const err = (await client.createPayment(baseParams).catch((e: unknown) => e)) as FlowApiError;
    expect(err).toBeInstanceOf(FlowApiError);
    expect(err.status).toBe(401);
    expect(err.hint).toMatch(/environment/);
    expect(err.hint).toContain('"sandbox"');
    expect(err.hint).toContain('environment: "production"');
    expect(err.message).toContain("apiKey not found");
    expect(err.message).toContain(err.hint!);
  });

  it("en producción sugiere sandbox", async () => {
    const { client } = mockClient([jsonResponse({ message: "apiKey not found" }, 401)], {
      environment: "production",
    });
    const err = (await client.getPaymentStatus("t").catch((e: unknown) => e)) as FlowApiError;
    expect(err.hint).toContain('environment: "sandbox"');
  });

  it("no agrega pista en errores que no son de credenciales", async () => {
    const { client } = mockClient([
      jsonResponse({ code: 1620, message: "The commerceOrder already exists" }, 400),
    ]);
    const err = (await client.createPayment(baseParams).catch((e: unknown) => e)) as FlowApiError;
    expect(err.hint).toBeUndefined();
  });

  it("lanza invalid_response si falta url/token", async () => {
    const { client } = mockClient([jsonResponse({ flowOrder: 1 })]);
    await expect(client.createPayment(baseParams)).rejects.toMatchObject({ code: "invalid_response" });
  });
});

describe("getPaymentStatus*", () => {
  it("hace GET firmado a payment/getStatus con el token en la query", async () => {
    const { client, calls } = mockClient([jsonResponse(samplePaidStatus)]);
    const status = await client.getPaymentStatus("tok-123");

    expect(status.status).toBe(2);
    expect(status.flowOrder).toBe(123456);

    const url = new URL(calls[0]!.url);
    expect(url.origin + url.pathname).toBe("https://sandbox.flow.cl/api/payment/getStatus");
    expect(calls[0]!.init?.method).toBe("GET");
    expect(calls[0]!.init?.body).toBeUndefined();
    expect(url.searchParams.get("token")).toBe("tok-123");
    expectValidSignature(url.searchParams);
  });

  it("consulta por commerceOrder usando payment/getStatusByCommerceId", async () => {
    const { client, calls } = mockClient([jsonResponse(samplePaidStatus)]);
    await client.getPaymentStatusByCommerceOrder("order-001");
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe("/api/payment/getStatusByCommerceId");
    expect(url.searchParams.get("commerceId")).toBe("order-001");
    expectValidSignature(url.searchParams);
  });

  it("consulta por flowOrder", async () => {
    const { client, calls } = mockClient([jsonResponse(samplePaidStatus)]);
    await client.getPaymentStatusByFlowOrder(123456);
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe("/api/payment/getStatusByFlowOrder");
    expect(url.searchParams.get("flowOrder")).toBe("123456");
  });

  it("rechaza entradas inválidas sin llamar a Flow", async () => {
    const { client, fetchMock } = mockClient([]);
    await expect(client.getPaymentStatus("")).rejects.toMatchObject({ code: "invalid_params" });
    await expect(client.getPaymentStatusByCommerceOrder(" ")).rejects.toMatchObject({
      code: "invalid_params",
    });
    await expect(client.getPaymentStatusByFlowOrder(0)).rejects.toMatchObject({
      code: "invalid_params",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("request: errores de red y respuesta", () => {
  it("envuelve errores de red como network_error", async () => {
    const { client } = mockClient([
      () => {
        throw new TypeError("fetch failed");
      },
    ]);
    const err = (await client.getPaymentStatus("t").catch((e: unknown) => e)) as FlowError;
    expect(err).toBeInstanceOf(FlowError);
    expect(err.code).toBe("network_error");
    expect(err.cause).toBeInstanceOf(TypeError);
  });

  it("reporta timeouts como timeout", async () => {
    const { client } = mockClient([
      () => {
        throw new DOMException("The operation timed out.", "TimeoutError");
      },
    ]);
    await expect(client.getPaymentStatus("t")).rejects.toMatchObject({ code: "timeout" });
  });

  it("aborta realmente la request al superar timeoutMs", async () => {
    const client = new FlowClient({
      apiKey: "k",
      secretKey: "s",
      timeoutMs: 20,
      fetch: (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    });
    await expect(client.getPaymentStatus("t")).rejects.toMatchObject({ code: "timeout" });
  });

  it("usa el texto crudo si el error no es JSON", async () => {
    const { client } = mockClient([new Response("Bad Gateway", { status: 502 })]);
    const err = (await client.getPaymentStatus("t").catch((e: unknown) => e)) as FlowApiError;
    expect(err.status).toBe(502);
    expect(err.message).toContain("Bad Gateway");
    expect(err.flowCode).toBeUndefined();
  });

  it("lanza invalid_response si una respuesta 200 no es JSON", async () => {
    const { client } = mockClient([new Response("<html>", { status: 200 })]);
    await expect(client.getPaymentStatus("t")).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("request() permite llamar endpoints no envueltos", async () => {
    const { client, calls } = mockClient([jsonResponse({ ok: true })]);
    const data = await client.request<{ ok: boolean }>("POST", "/refund/create", { amount: 100 });
    expect(data.ok).toBe(true);
    expect(calls[0]!.url).toBe("https://sandbox.flow.cl/api/refund/create");
    expectValidSignature(bodyParams(calls[0]!.init));
  });
});

describe("v0.2: resiliencia, headers y endpoints adicionales de pagos", () => {
  it("FLOW_CLIENT_VERSION coincide con package.json", () => {
    const pkg = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ) as { version: string };
    expect(FLOW_CLIENT_VERSION).toBe(pkg.version);
  });

  it("valida retries y retryDelayMs en el constructor", () => {
    expect(
      () => new FlowClient({ apiKey: "k", secretKey: "s", retries: -1 }),
    ).toThrow(/retries/);
    expect(
      () => new FlowClient({ apiKey: "k", secretKey: "s", retryDelayMs: 0 }),
    ).toThrow(/retryDelayMs/);
  });

  it("envía User-Agent por defecto y permite personalizarlo u omitirlo", async () => {
    const { client: defaultClient, calls: c1 } = mockClient([jsonResponse(samplePaidStatus)]);
    await defaultClient.getPaymentStatus("t");
    expect((c1[0]!.init?.headers as Record<string, string>)["User-Agent"]).toBe(
      `flow-cl-node/${FLOW_CLIENT_VERSION}`,
    );

    const { client: customClient, calls: c2 } = mockClient([jsonResponse(samplePaidStatus)], {
      userAgent: "mi-app/1.0",
    });
    await customClient.getPaymentStatus("t");
    expect((c2[0]!.init?.headers as Record<string, string>)["User-Agent"]).toBe("mi-app/1.0");

    const { client: noUaClient, calls: c3 } = mockClient([jsonResponse(samplePaidStatus)], {
      userAgent: false,
    });
    await noUaClient.getPaymentStatus("t");
    expect((c3[0]!.init?.headers as Record<string, string>)["User-Agent"]).toBeUndefined();
  });

  it("no pisa extraParams cuando los parámetros opcionales de createPayment vienen undefined", async () => {
    const { client, calls } = mockClient([
      jsonResponse({ url: "https://x/pay", token: "t", flowOrder: 1 }),
    ]);

    await client.createPayment({
      commerceOrder: "order-002",
      subject: "Plan",
      amount: 5000,
      email: "a@b.cl",
      urlConfirmation: "https://example.com/confirm",
      urlReturn: "https://example.com/return",
      extraParams: { timeout: 600, merchantId: "m-1" },
    });

    const params = bodyParams(calls[0]!.init);
    expect(params.get("timeout")).toBe("600");
    expect(params.get("merchantId")).toBe("m-1");
    expectValidSignature(params);
  });

  it("envuelve timeout durante res.text() como FlowError('timeout')", async () => {
    const hangingResponse = {
      ok: true,
      status: 200,
      statusText: "OK",
      headers: new Headers(),
      text: () => Promise.reject(new DOMException("The operation timed out.", "TimeoutError")),
    } as unknown as Response;

    const { client } = mockClient([hangingResponse]);
    await expect(client.getPaymentStatus("t")).rejects.toMatchObject({
      code: "timeout",
      isRetryable: true,
    });
  });

  it("cancela con code 'aborted' si se aborta el AbortSignal externo", async () => {
    const ac = new AbortController();
    const { client } = mockClient([
      () =>
        new Promise<Response>((_resolve, reject) => {
          ac.signal.addEventListener("abort", () => reject(ac.signal.reason));
        }),
    ]);

    const promise = client.getPaymentStatus("t", { signal: ac.signal });
    ac.abort(new Error("user cancelled"));
    const err = (await promise.catch((e: unknown) => e)) as FlowError;
    expect(err).toBeInstanceOf(FlowError);
    expect(err.code).toBe("aborted");
    expect(err.isRetryable).toBe(false);
  });

  it("cancela de inmediato si el AbortSignal ya viene abortado", async () => {
    const ac = new AbortController();
    ac.abort();
    const { client, fetchMock } = mockClient([]);
    await expect(client.getPaymentStatus("t", { signal: ac.signal })).rejects.toMatchObject({
      code: "aborted",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("expone isRetryable en FlowError y FlowApiError", () => {
    expect(new FlowError("network_error", "net").isRetryable).toBe(true);
    expect(new FlowError("timeout", "to").isRetryable).toBe(true);
    expect(new FlowError("invalid_params", "bad").isRetryable).toBe(false);
    expect(new FlowError("aborted", "abort").isRetryable).toBe(false);

    expect(
      new FlowApiError({ status: 429, endpoint: "x", message: "rate", body: null }).isRetryable,
    ).toBe(true);
    expect(
      new FlowApiError({ status: 503, endpoint: "x", message: "down", body: null }).isRetryable,
    ).toBe(true);
    expect(
      new FlowApiError({ status: 400, endpoint: "x", message: "bad", body: null }).isRetryable,
    ).toBe(false);
  });

  it("reintenta GET ante 502/429/network_error y respeta Retry-After", async () => {
    const { client, calls } = mockClient(
      [
        new Response("Bad Gateway", { status: 502 }),
        new Response(JSON.stringify({ message: "rate limit" }), {
          status: 429,
          headers: { "Retry-After": "0.01", "Content-Type": "application/json" },
        }),
        () => {
          throw new TypeError("transient");
        },
        jsonResponse(samplePaidStatus),
      ],
      { retries: 3, retryDelayMs: 5 },
    );

    const status = await client.getPaymentStatus("tok-retry");
    expect(status.flowOrder).toBe(123456);
    expect(calls).toHaveLength(4);
  });

  it("no reintenta GET en errores 400/401 no transitorios", async () => {
    const { client, calls } = mockClient(
      [jsonResponse({ code: 108, message: "apiKey not found" }, 401)],
      { retries: 3, retryDelayMs: 5 },
    );
    await expect(client.getPaymentStatus("t")).rejects.toBeInstanceOf(FlowApiError);
    expect(calls).toHaveLength(1);
  });

  it("nunca reintenta POST aunque retries sea > 0", async () => {
    const { client, calls } = mockClient(
      [new Response("Service Unavailable", { status: 503 })],
      { retries: 3, retryDelayMs: 5 },
    );

    await expect(
      client.createPayment({
        commerceOrder: "o-1",
        subject: "Test",
        amount: 1000,
        email: "a@b.cl",
        urlConfirmation: "https://example.com/c",
        urlReturn: "https://example.com/r",
      }),
    ).rejects.toMatchObject({ status: 503 });
    expect(calls).toHaveLength(1);
  });

  it("cancela durante la espera de backoff si se aborta el signal", async () => {
    const ac = new AbortController();
    const { client, calls } = mockClient(
      [new Response("Service Unavailable", { status: 503 })],
      { retries: 2, retryDelayMs: 5000 },
    );

    const promise = client.getPaymentStatus("t", { signal: ac.signal });
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 15));
    ac.abort();
    await expect(promise).rejects.toMatchObject({ code: "aborted" });
  });

  it("createEmailPayment envía POST firmado a payment/createEmail", async () => {
    const { client, calls } = mockClient([
      jsonResponse({ url: "https://sandbox.flow.cl/app/web/pay.php", token: "ETOK", flowOrder: 77 }),
    ]);

    const res = await client.createEmailPayment({
      commerceOrder: "email-1",
      subject: "Factura 1",
      amount: 15000,
      email: "cliente@example.com",
      payerName: "Ana",
      urlConfirmation: "https://example.com/confirm",
      urlReturn: "https://example.com/return",
      forward_days: 2,
      forward_times: 3,
      timeout: 3600,
      checkout_timeout: 600,
      optional: { invoice: 1 },
    });

    expect(res.redirectUrl).toBe("https://sandbox.flow.cl/app/web/pay.php?token=ETOK");
    expect(calls[0]!.url).toBe("https://sandbox.flow.cl/api/payment/createEmail");
    const params = bodyParams(calls[0]!.init);
    expect(params.get("payerName")).toBe("Ana");
    expect(params.get("forward_days")).toBe("2");
    expect(params.get("forward_times")).toBe("3");
    expect(params.get("checkout_timeout")).toBe("600");
    expect(params.get("optional")).toBe('{"invoice":1}');
    expectValidSignature(params);
  });

  it("getPaymentStatusExtended llama GET payment/getStatusExtended", async () => {
    const extended = { ...samplePaidStatus, media: "Webpay", cardNumber: "**** 1234" };
    const { client, calls } = mockClient([jsonResponse(extended)]);
    const res = await client.getPaymentStatusExtended("tok-ext");
    expect(res.cardNumber).toBe("**** 1234");
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe("/api/payment/getStatusExtended");
    expect(url.searchParams.get("token")).toBe("tok-ext");
    expectValidSignature(url.searchParams);
  });

  it("getPayments llama GET payment/getPayments y valida fecha y paginación", async () => {
    const { client, calls, fetchMock } = mockClient([
      jsonResponse({ total: 1, hasMore: false, data: [samplePaidStatus] }),
    ]);

    const list = await client.getPayments({ date: "2026-01-15", start: 0, limit: 50 });
    expect(list.total).toBe(1);
    expect(list.data).toHaveLength(1);
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe("/api/payment/getPayments");
    expect(url.searchParams.get("date")).toBe("2026-01-15");
    expect(url.searchParams.get("limit")).toBe("50");
    expectValidSignature(url.searchParams);

    await expect(client.getPayments({ date: "2026-02-30" })).rejects.toMatchObject({
      code: "invalid_params",
    });
    await expect(client.getPayments({ date: "15-01-2026" })).rejects.toMatchObject({
      code: "invalid_params",
    });
    await expect(client.getPayments({ date: "2026-01-15", limit: 101 })).rejects.toMatchObject({
      code: "invalid_params",
    });
    await expect(client.getPayments({ date: "2026-01-15", start: -1 })).rejects.toMatchObject({
      code: "invalid_params",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
