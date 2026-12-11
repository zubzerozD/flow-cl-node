/* global console */
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

const esm = await import("../dist/index.js");
const cjs = require("../dist/index.cjs");

const expectedExports = [
  "FlowClient",
  "FlowError",
  "FlowApiError",
  "FlowRefundsResource",
  "FlowCustomersResource",
  "FlowPlansResource",
  "FlowSubscriptionsResource",
  "signParams",
  "buildSignedParams",
  "extractFlowToken",
  "isPaid",
  "isPending",
  "isFailed",
  "assertPaymentMatches",
  "FLOW_API_URLS",
  "FLOW_CLIENT_VERSION",
  "FLOW_PAYMENT_METHOD_ALL",
  "FlowPaymentStatusCode",
  "FlowPlanInterval",
];

for (const name of expectedExports) {
  assert.ok(name in esm, `Falta export ESM: ${name}`);
  assert.ok(name in cjs, `Falta export CJS: ${name}`);
}

const sampleParams = { amount: 9990, commerceOrder: "order-1", apiKey: "k" };
assert.equal(
  esm.signParams(sampleParams, "secret"),
  cjs.signParams(sampleParams, "secret"),
);

const esmClient = new esm.FlowClient({ apiKey: "k", secretKey: "s" });
const cjsClient = new cjs.FlowClient({ apiKey: "k", secretKey: "s" });

assert.ok(esmClient.refunds instanceof esm.FlowRefundsResource);
assert.ok(esmClient.customers instanceof esm.FlowCustomersResource);
assert.ok(esmClient.plans instanceof esm.FlowPlansResource);
assert.ok(esmClient.subscriptions instanceof esm.FlowSubscriptionsResource);
assert.ok(cjsClient.refunds instanceof cjs.FlowRefundsResource);

console.log(`smoke-dist OK (${esm.FLOW_CLIENT_VERSION})`);
