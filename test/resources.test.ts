import { describe, expect, it } from "vitest";
import { FlowPlanInterval, signParams } from "../src/index.js";
import { TEST_SECRET_KEY, jsonResponse, mockClient, samplePaidStatus } from "./helpers.js";

function bodyParams(init: RequestInit | undefined): URLSearchParams {
  return new URLSearchParams(String(init?.body ?? ""));
}

function expectValidSignature(params: URLSearchParams) {
  const obj = Object.fromEntries(params.entries());
  const { s, ...rest } = obj;
  expect(s).toBe(signParams(rest, TEST_SECRET_KEY));
}

describe("flow.refunds", () => {
  const sampleRefund = {
    token: "ref-tok",
    flowRefundOrder: 9001,
    refundCommerceOrder: "ref-1",
    receiverEmail: "cliente@example.com",
    date: "2026-01-15 12:00:00",
    status: "created",
    amount: 5000,
    fee: 0,
  };

  it("create(), cancel(), getStatus() y verifyCallback() envían llamadas firmadas", async () => {
    const { client, calls } = mockClient([
      jsonResponse(sampleRefund),
      jsonResponse({ ...sampleRefund, status: "canceled" }),
      jsonResponse({ ...sampleRefund, status: "refunded" }),
      jsonResponse({ ...sampleRefund, status: "refunded" }),
    ]);

    const created = await client.refunds.create({
      refundCommerceOrder: "ref-1",
      receiverEmail: "cliente@example.com",
      amount: 5000,
      urlCallBack: "https://example.com/refund-cb",
      commerceTrxId: "order-001",
    });
    expect(created.flowRefundOrder).toBe(9001);
    expect(calls[0]!.url).toBe("https://sandbox.flow.cl/api/refund/create");
    expectValidSignature(bodyParams(calls[0]!.init));

    const canceled = await client.refunds.cancel("ref-tok");
    expect(canceled.status).toBe("canceled");
    expect(calls[1]!.url).toBe("https://sandbox.flow.cl/api/refund/cancel");
    expectValidSignature(bodyParams(calls[1]!.init));

    const status = await client.refunds.getStatus("ref-tok");
    expect(status.status).toBe("refunded");
    const statusUrl = new URL(calls[2]!.url);
    expect(statusUrl.pathname).toBe("/api/refund/getStatus");
    expectValidSignature(statusUrl.searchParams);

    const cb = await client.refunds.verifyCallback("token=ref-tok");
    expect(cb.token).toBe("ref-tok");
    expect(cb.refund.status).toBe("refunded");
  });

  it("valida parámetros de refunds antes de llamar a Flow", async () => {
    const { client, fetchMock } = mockClient([]);
    await expect(
      client.refunds.create({
        refundCommerceOrder: "ref-1",
        receiverEmail: "cliente@example.com",
        amount: 5000,
        urlCallBack: "https://example.com/cb",
      }),
    ).rejects.toMatchObject({ code: "invalid_params" });

    await expect(
      client.refunds.create({
        refundCommerceOrder: "ref-1",
        receiverEmail: "cliente@example.com",
        amount: 5000,
        urlCallBack: "ftp://bad",
        flowTrxId: 123,
      }),
    ).rejects.toMatchObject({ code: "invalid_params" });

    await expect(client.refunds.verifyCallback({})).rejects.toMatchObject({
      code: "missing_token",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("flow.customers", () => {
  const sampleCustomer = {
    customerId: "cus_123",
    email: "cliente@example.com",
    name: "Ana Pérez",
    externalId: "user-1",
    status: "1",
  };

  it("create, get, register, getRegisterStatus, unRegister y charge", async () => {
    const { client, calls } = mockClient([
      jsonResponse(sampleCustomer),
      jsonResponse(sampleCustomer),
      jsonResponse({ url: "https://sandbox.flow.cl/app/customer/reg.php", token: "REG+1" }),
      jsonResponse({ ...sampleCustomer, creditCardType: "Visa", last4CardDigits: "4242" }),
      jsonResponse({ ...sampleCustomer, creditCardType: null }),
      jsonResponse(samplePaidStatus),
    ]);

    const c = await client.customers.create({
      name: "Ana Pérez",
      email: "cliente@example.com",
      externalId: "user-1",
    });
    expect(c.customerId).toBe("cus_123");
    expectValidSignature(bodyParams(calls[0]!.init));

    await client.customers.get("cus_123");
    expect(new URL(calls[1]!.url).pathname).toBe("/api/customer/get");

    const reg = await client.customers.register({
      customerId: "cus_123",
      url_return: "https://example.com/card-return",
    });
    expect(reg.redirectUrl).toBe("https://sandbox.flow.cl/app/customer/reg.php?token=REG%2B1");
    expectValidSignature(bodyParams(calls[2]!.init));

    const regStatus = await client.customers.getRegisterStatus("REG+1");
    expect(regStatus.last4CardDigits).toBe("4242");

    await client.customers.unRegister("cus_123");
    expect(calls[4]!.url).toBe("https://sandbox.flow.cl/api/customer/unRegister");

    const charged = await client.customers.charge({
      customerId: "cus_123",
      amount: 9990,
      subject: "Renovación",
      commerceOrder: "ord-99",
      optionals: { cycle: 2 },
    });
    expect(charged.status).toBe(2);
    const chargeParams = bodyParams(calls[5]!.init);
    expect(chargeParams.get("optionals")).toBe('{"cycle":2}');
    expectValidSignature(chargeParams);
  });

  it("valida url_return, monto CLP y respuesta de register", async () => {
    const { client, fetchMock } = mockClient([jsonResponse({ token: "only-token" })]);
    await expect(
      client.customers.register({ customerId: "cus_1", url_return: "invalid" }),
    ).rejects.toMatchObject({ code: "invalid_params" });
    await expect(
      client.customers.charge({
        customerId: "cus_1",
        amount: 10.5,
        subject: "x",
        commerceOrder: "o",
      }),
    ).rejects.toMatchObject({ code: "invalid_params" });
    expect(fetchMock).not.toHaveBeenCalled();

    await expect(
      client.customers.register({ customerId: "cus_1", url_return: "https://example.com/r" }),
    ).rejects.toMatchObject({ code: "invalid_response" });
  });
});

describe("flow.plans y flow.subscriptions", () => {
  const samplePlan = {
    planId: "plan-pro",
    name: "Plan Pro",
    currency: "CLP",
    amount: 9990,
    interval: FlowPlanInterval.MONTHLY,
  };

  const sampleSub = {
    subscriptionId: "sub_1",
    planId: "plan-pro",
    customerId: "cus_123",
    status: 1,
  };

  it("plans.create, plans.get y plans.list", async () => {
    const { client, calls } = mockClient([
      jsonResponse(samplePlan),
      jsonResponse(samplePlan),
      jsonResponse({ total: 1, hasMore: 0, data: [samplePlan] }),
    ]);

    const created = await client.plans.create({
      planId: "plan-pro",
      name: "Plan Pro",
      amount: 9990,
      interval: FlowPlanInterval.MONTHLY,
      trial_period_days: 7,
      urlCallback: "https://example.com/plan-cb",
    });
    expect(created.planId).toBe("plan-pro");
    expectValidSignature(bodyParams(calls[0]!.init));

    await client.plans.get("plan-pro");
    expect(new URL(calls[1]!.url).pathname).toBe("/api/plans/get");

    const listed = await client.plans.list({ start: 0, limit: 20, status: 1 });
    expect(listed.data).toHaveLength(1);
    const listUrl = new URL(calls[2]!.url);
    expect(listUrl.pathname).toBe("/api/plans/list");
    expect(listUrl.searchParams.get("limit")).toBe("20");
    expectValidSignature(listUrl.searchParams);
  });

  it("subscriptions.create, get, list y cancel", async () => {
    const { client, calls } = mockClient([
      jsonResponse(sampleSub),
      jsonResponse(sampleSub),
      jsonResponse({ total: 1, hasMore: false, data: [sampleSub] }),
      jsonResponse({ ...sampleSub, cancel_at_period_end: 1 }),
    ]);

    const sub = await client.subscriptions.create({
      planId: "plan-pro",
      customerId: "cus_123",
      subscription_start: "2026-02-01",
    });
    expect(sub.subscriptionId).toBe("sub_1");
    expectValidSignature(bodyParams(calls[0]!.init));

    await client.subscriptions.get("sub_1");
    expect(new URL(calls[1]!.url).pathname).toBe("/api/subscription/get");

    await client.subscriptions.list({ planId: "plan-pro", limit: 10 });
    expect(new URL(calls[2]!.url).pathname).toBe("/api/subscription/list");

    await client.subscriptions.cancel({ subscriptionId: "sub_1", at_period_end: true });
    expect(bodyParams(calls[3]!.init).get("at_period_end")).toBe("1");
    expectValidSignature(bodyParams(calls[3]!.init));
  });

  it("valida parámetros de plans y subscriptions", async () => {
    const { client, fetchMock } = mockClient([]);
    await expect(
      client.plans.create({
        planId: "p",
        name: "n",
        amount: 1000,
        interval: 9 as never,
      }),
    ).rejects.toMatchObject({ code: "invalid_params" });

    await expect(client.plans.list({ limit: 200 })).rejects.toMatchObject({
      code: "invalid_params",
    });

    await expect(
      client.subscriptions.create({
        planId: "p",
        customerId: "c",
        subscription_start: "2026-02-29",
      }),
    ).rejects.toMatchObject({ code: "invalid_params" });

    await expect(
      client.subscriptions.cancel({
        subscriptionId: "sub_1",
        at_period_end: 2 as never,
      }),
    ).rejects.toMatchObject({ code: "invalid_params" });

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
