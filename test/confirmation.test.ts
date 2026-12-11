import { describe, expect, it } from "vitest";
import {
  FlowError,
  assertPaymentMatches,
  extractFlowToken,
  isFailed,
  isPaid,
  isPending,
} from "../src/index.js";
import type { FlowPaymentStatus } from "../src/index.js";
import { jsonResponse, mockClient, samplePaidStatus } from "./helpers.js";

const paid = samplePaidStatus as unknown as FlowPaymentStatus;

describe("extractFlowToken", () => {
  it("lee el token de un Request POST form-urlencoded (urlConfirmation)", async () => {
    const req = new Request("https://example.com/api/flow/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "token=abc123",
    });
    expect(await extractFlowToken(req)).toBe("abc123");
  });

  it("lee el token de un Request POST JSON", async () => {
    const req = new Request("https://example.com/x", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: " tok " }),
    });
    expect(await extractFlowToken(req)).toBe("tok");
  });

  it("lee el token de la query en un GET (urlReturn)", async () => {
    const req = new Request("https://example.com/return?token=fromquery");
    expect(await extractFlowToken(req)).toBe("fromquery");
  });

  it("usa la query si el cuerpo POST no trae token", async () => {
    const req = new Request("https://example.com/return?token=q", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "foo=bar",
    });
    expect(await extractFlowToken(req)).toBe("q");
  });

  it("acepta req.body de Express, URLSearchParams y cuerpo crudo", async () => {
    expect(await extractFlowToken({ token: "express" })).toBe("express");
    expect(await extractFlowToken(new URLSearchParams("token=usp"))).toBe("usp");
    expect(await extractFlowToken("token=raw&x=1")).toBe("raw");
  });

  it("acepta URLs completas, rutas relativas, JSON string y POST text/plain", async () => {
    expect(await extractFlowToken("https://app.cl/return?token=fullurl&ok=1")).toBe("fullurl");
    expect(await extractFlowToken("/api/flow/return?token=relstr")).toBe("relstr");
    expect(await extractFlowToken('{"token":"jsontok"}')).toBe("jsontok");

    const relReq = {
      method: "GET",
      url: "/api/flow/return?token=relreq",
      headers: new Headers(),
      formData: async () => new FormData(),
    } as unknown as Request;
    expect(await extractFlowToken(relReq)).toBe("relreq");

    const upperCtReq = new Request("https://example.com/confirm", {
      method: "POST",
      headers: { "Content-Type": "APPLICATION/X-WWW-FORM-URLENCODED" },
      body: "token=upperct",
    });
    expect(await extractFlowToken(upperCtReq)).toBe("upperct");

    const plainReq = new Request("https://example.com/confirm", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "token=plaintok",
    });
    expect(await extractFlowToken(plainReq)).toBe("plaintok");
  });

  it("devuelve null para tokens ausentes, vacíos, no-string o demasiado largos", async () => {
    expect(await extractFlowToken({})).toBeNull();
    expect(await extractFlowToken({ token: "   " })).toBeNull();
    expect(await extractFlowToken({ token: 123 })).toBeNull();
    expect(await extractFlowToken({ token: "a".repeat(201) })).toBeNull();
    expect(await extractFlowToken("")).toBeNull();
  });
});

describe("helpers de estado", () => {
  it("clasifica los estados", () => {
    expect(isPaid({ status: 2 })).toBe(true);
    expect(isPending({ status: 1 })).toBe(true);
    expect(isFailed({ status: 3 })).toBe(true);
    expect(isFailed({ status: 4 })).toBe(true);
    expect(isPaid({ status: 1 })).toBe(false);
  });

  it("assertPaymentMatches acepta un pago que coincide (incluyendo amount string)", () => {
    expect(() =>
      assertPaymentMatches(paid, { commerceOrder: "order-001", amount: 9990, currency: "clp" }),
    ).not.toThrow();
    expect(() =>
      assertPaymentMatches({ ...paid, amount: "9990" }, { amount: 9990 }),
    ).not.toThrow();
  });

  it("assertPaymentMatches rechaza amount null o vacío aunque expected sea 0", () => {
    expect(() =>
      assertPaymentMatches({ ...paid, amount: "" }, { amount: 0 }),
    ).toThrow(/payment_mismatch|no coincide/);
    expect(() =>
      assertPaymentMatches({ ...paid, amount: null as unknown as number }, { amount: 0 }),
    ).toThrow(/no coincide/);
  });

  it("assertPaymentMatches lanza payment_mismatch", () => {
    try {
      assertPaymentMatches(paid, { amount: 100, commerceOrder: "otra" });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(FlowError);
      expect((err as FlowError).code).toBe("payment_mismatch");
      expect((err as FlowError).message).toMatch(/amount.*commerceOrder|commerceOrder.*amount/);
    }
  });
});

describe("FlowClient#verifyConfirmation", () => {
  it("extrae el token, consulta el estado firmado y marca paid", async () => {
    const { client, calls } = mockClient([jsonResponse(samplePaidStatus)]);
    const req = new Request("https://example.com/api/flow/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "token=tok-xyz",
    });

    const result = await client.verifyConfirmation(req, {
      expected: { commerceOrder: "order-001", amount: 9990 },
    });

    expect(result.token).toBe("tok-xyz");
    expect(result.paid).toBe(true);
    expect(result.payment.flowOrder).toBe(123456);
    expect(new URL(calls[0]!.url).searchParams.get("token")).toBe("tok-xyz");
  });

  it("devuelve paid=false para pagos pendientes", async () => {
    const { client } = mockClient([jsonResponse({ ...samplePaidStatus, status: 1 })]);
    const result = await client.verifyConfirmation({ token: "t" });
    expect(result.paid).toBe(false);
  });

  it("lanza missing_token sin llamar a Flow", async () => {
    const { client, fetchMock } = mockClient([]);
    await expect(client.verifyConfirmation({})).rejects.toMatchObject({ code: "missing_token" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lanza payment_mismatch si el monto no coincide", async () => {
    const { client } = mockClient([jsonResponse(samplePaidStatus)]);
    await expect(
      client.verifyConfirmation({ token: "t" }, { expected: { amount: 1 } }),
    ).rejects.toMatchObject({ code: "payment_mismatch" });
  });

  it("acepta expected como función síncrona o asíncrona", async () => {
    const { client } = mockClient([
      jsonResponse(samplePaidStatus),
      jsonResponse(samplePaidStatus),
    ]);

    const ok = await client.verifyConfirmation(
      { token: "t1" },
      {
        expected: async (payment) => ({
          commerceOrder: payment.commerceOrder,
          amount: 9990,
          currency: "CLP",
        }),
      },
    );
    expect(ok.paid).toBe(true);

    await expect(
      client.verifyConfirmation(
        { token: "t2" },
        { expected: () => ({ amount: 5000 }) },
      ),
    ).rejects.toMatchObject({ code: "payment_mismatch" });
  });
});
