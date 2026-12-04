import { describe, expect, it } from "vitest";
import {
  FLOW_API_URLS,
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
