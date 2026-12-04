import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildSignedParams, signParams } from "../src/index.js";

const SECRET = "test-secret-key";

function referenceSign(toSign: string): string {
  return createHmac("sha256", SECRET).update(toSign).digest("hex");
}

describe("signParams", () => {
  it("ordena las claves alfabéticamente y concatena nombre+valor", () => {
    const sig = signParams({ token: "abc", apiKey: "key", amount: 1000 }, SECRET);
    expect(sig).toBe(referenceSign("amount1000apiKeykeytokenabc"));
    expect(sig).toMatch(/^[0-9a-f]{64}$/);
  });

  it("es independiente del orden de inserción", () => {
    const a = signParams({ b: "2", a: "1", c: "3" }, SECRET);
    const b = signParams({ c: "3", a: "1", b: "2" }, SECRET);
    expect(a).toBe(b);
  });

  it("excluye el parámetro s y los valores undefined/null", () => {
    const sig = signParams({ a: "1", s: "firma-anterior", b: undefined, c: null }, SECRET);
    expect(sig).toBe(referenceSign("a1"));
  });

  it("convierte números y booleanos a string", () => {
    expect(signParams({ n: 9, t: true }, SECRET)).toBe(referenceSign("n9ttrue"));
  });

  it("firma caracteres no ASCII como UTF-8", () => {
    expect(signParams({ subject: "Suscripción año" }, SECRET)).toBe(
      referenceSign("subjectSuscripción año"),
    );
  });

  it("cambia si cambia la secret key", () => {
    expect(signParams({ a: "1" }, SECRET)).not.toBe(signParams({ a: "1" }, "otra"));
  });
});

describe("buildSignedParams", () => {
  it("agrega apiKey y una firma s válida", () => {
    const params = buildSignedParams({ token: "tok", empty: undefined }, "key", SECRET);
    expect(params.get("apiKey")).toBe("key");
    expect(params.get("token")).toBe("tok");
    expect(params.has("empty")).toBe(false);
    expect(params.get("s")).toBe(referenceSign("apiKeykeytokentok"));
  });
});
