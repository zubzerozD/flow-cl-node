# flow-cl-node

[![CI](https://github.com/zubzerozD/flow-cl-node/actions/workflows/ci.yml/badge.svg)](https://github.com/zubzerozD/flow-cl-node/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/flow-cl-node.svg)](https://www.npmjs.com/package/flow-cl-node)
[![license](https://img.shields.io/npm/l/flow-cl-node.svg)](./LICENSE)

Cliente TypeScript **sin dependencias** para la API de pagos de [Flow.cl](https://www.flow.cl) (Chile).

TypeScript client with **zero runtime dependencies** for the [Flow.cl](https://www.flow.cl) payments API (Chile). [English below](#english).

> Proyecto comunitario, no oficial. No está afiliado a Flow.cl.
> Community project, not affiliated with Flow.cl.

---

## Español

### Características

- Firma HMAC-SHA256 de parámetros según la especificación de Flow.
- Pagos: `payment/create`, `payment/createEmail`, `payment/getStatus`, `payment/getStatusExtended`, `payment/getStatusByCommerceId`, `payment/getStatusByFlowOrder` y `payment/getPayments`.
- Sub-recursos tipados: `flow.refunds` (`create`, `cancel`, `getStatus`, `verifyCallback`), `flow.customers` (`create`, `get`, `register`, `getRegisterStatus`, `unRegister`, `charge`), `flow.plans` (`create`, `get`, `list`) y `flow.subscriptions` (`create`, `get`, `list`, `cancel`).
- Verificación de confirmaciones (`urlConfirmation`) y retornos (`urlReturn`) consultando el estado real a Flow, con `expected` estático o función asíncrona.
- Cancelación con `AbortSignal`, `timeoutMs` por llamada y reintentos opcionales con backoff exponencial solo en llamadas `GET`.
- Sandbox y producción, tipos estrictos, errores tipados (`FlowError`, `FlowApiError` con `isRetryable`).
- Cero dependencias en runtime: usa `node:crypto` y `fetch` nativo. ESM y CommonJS.

Requiere **Node.js 18.17 o superior**. Usa `node:crypto`, así que corre en el servidor (Node, runtime `nodejs` de Next.js, Express, etc.), no en el navegador ni en el Edge runtime.

### Instalación

```bash
npm install flow-cl-node
# o
pnpm add flow-cl-node
# o
yarn add flow-cl-node
```

### Configuración

Obtén tu `apiKey` y `secretKey` en Flow -> *Mis datos* -> *Integración*. Para pruebas crea una cuenta en [sandbox.flow.cl](https://sandbox.flow.cl).

```ts
import { FlowClient } from "flow-cl-node";

const flow = new FlowClient({
  apiKey: process.env.FLOW_API_KEY!,
  secretKey: process.env.FLOW_SECRET_KEY!,
  environment: "sandbox", // "sandbox" (por defecto) | "production"
  // timeoutMs: 15000,
  // retries: 2,         // reintentos automáticos en llamadas GET ante 429/5xx/red/timeout
  // retryDelayMs: 300,  // espera base para backoff exponencial
  // userAgent: "mi-app/1.0", // o false para omitir el header User-Agent
  // baseUrl: "https://mi-proxy.example.com/flow",
  // fetch: customFetch,
});
```

> La `secretKey` nunca debe llegar al navegador. Crea el cliente solo en código de servidor.

> **El ambiente por defecto es `sandbox`.** Las keys de sandbox y de producción son distintas: si usas keys de producción sin `environment: "production"` (o al revés), Flow responde **401 "apiKey not found"**. En ese caso `FlowApiError` trae una pista en `err.hint`.

### Crear un pago

```ts
const payment = await flow.createPayment({
  commerceOrder: "orden-1001",       // id único de tu orden
  subject: "Plan mensual",
  amount: 9990,                      // CLP: entero
  email: "cliente@example.com",
  urlConfirmation: "https://tu-app.cl/api/flow/confirm",
  urlReturn: "https://tu-app.cl/api/flow/return",
  // currency: "CLP",               // por defecto
  // paymentMethod: 9,              // por defecto: todos los medios
  // timeout: 1800,                 // segundos hasta que expira la orden
  // optional: { plan: "pro" },     // se serializa como JSON
});

// Redirige al pagador:
// payment.redirectUrl === `${payment.url}?token=${payment.token}`
```

También puedes generar un cobro por correo con `flow.createEmailPayment(...)` (`payment/createEmail`).

### Consultar el estado y conciliar pagos

```ts
import { FlowPaymentStatusCode, isPaid } from "flow-cl-node";

const status = await flow.getPaymentStatus(token);
const extended = await flow.getPaymentStatusExtended(token);
const byOrder = await flow.getPaymentStatusByCommerceOrder("orden-1001");
const byFlowOrder = await flow.getPaymentStatusByFlowOrder(123456);
const page = await flow.getPayments({ date: "2026-01-15", start: 0, limit: 50 });

if (status.status === FlowPaymentStatusCode.PAID) { /* ... */ }
if (isPaid(status)) { /* lo mismo */ }
```

| `status` | Constante | Significado |
| --- | --- | --- |
| 1 | `FlowPaymentStatusCode.PENDING` | Pendiente |
| 2 | `FlowPaymentStatusCode.PAID` | Pagado |
| 3 | `FlowPaymentStatusCode.REJECTED` | Rechazado |
| 4 | `FlowPaymentStatusCode.CANCELLED` | Anulado |

### Confirmaciones (webhook)

Flow hace un `POST application/x-www-form-urlencoded` a tu `urlConfirmation` con un único campo, `token`. **Ese POST no viene firmado**, así que no se debe confiar en él. `verifyConfirmation` extrae el token y consulta el estado real a Flow con una llamada firmada:

```ts
const { token, payment, paid } = await flow.verifyConfirmation(input, {
  // Opcional: objeto estático o callback asíncrono para validar contra tu BD.
  // Lanza FlowError("payment_mismatch") si algún campo no coincide.
  expected: async (flowPayment) => {
    const order = await findOrder(flowPayment.commerceOrder);
    return { commerceOrder: order.id, amount: order.amount, currency: "CLP" };
  },
});
```

`input` puede ser un `Request` web (Next.js App Router, Hono, Remix…), el `req.body` de Express, `URLSearchParams`, una URL completa o el cuerpo crudo. Si solo necesitas el token, usa `extractFlowToken(input)`.

> **Ojo: con un `Request`, `verifyConfirmation` (y `extractFlowToken`) leen y consumen el body.** Después no puedes volver a llamar a `req.formData()`, `req.json()` ni `req.text()`. Si necesitas el body para otra cosa, pasa una copia: `verifyConfirmation(req.clone())`. O léelo tú primero y entrega el texto: `const raw = await req.text(); await flow.verifyConfirmation(raw);`.

Buenas prácticas:

- **Idempotencia**: Flow puede notificar más de una vez, y `urlReturn` puede llegar antes o después de la confirmación. Acredita una sola vez por `flowOrder` (por ejemplo, con un índice `UNIQUE`).
- Responde **2xx** cuando procesaste la notificación, **4xx** ante tokens inválidos o `payment_mismatch` y **5xx** ante errores transitorios (`err.isRetryable`) o de base de datos, para que Flow reintente.
- Compara monto y orden con lo que guardaste (`expected`).

#### Idempotencia: acreditar una sola vez

La misma confirmación puede entrar dos veces (Flow reintenta, o `urlReturn` y `urlConfirmation` llegan casi juntas). Si cada llegada marca el pedido como pagado y envía el correo, el cliente recibe todo doble. Haz el cambio de estado en **una sola operación atómica** que solo tenga efecto la primera vez, y dispara los efectos secundarios únicamente cuando esa operación cambió algo:

```sql
-- Una vez: cada orden de Flow se acredita a lo más una vez.
ALTER TABLE orders ADD COLUMN flow_order bigint UNIQUE;
```

```ts
if (paid) {
  // Solo actualiza si el pedido todavía no estaba pagado.
  const { rowCount } = await db.query(
    `UPDATE orders
        SET status = 'paid', flow_order = $2, paid_at = now()
      WHERE id = $1 AND status <> 'paid'`,
    [payment.commerceOrder, payment.flowOrder],
  );
  if (rowCount === 1) {
    await sendReceipt(payment.commerceOrder); // correo, stock, etc.: solo la primera vez
  }
}
// En ambos casos responde 2xx: una confirmación repetida no es un error.
```

La librería no puede hacer esto por ti, porque depende de tu base de datos: `verifyConfirmation` garantiza que el estado es el real, y tu app garantiza que se procese una sola vez.

### Reembolsos, clientes, planes y suscripciones

```ts
import { FlowPlanInterval } from "flow-cl-node";

// Reembolsos
const refund = await flow.refunds.create({
  refundCommerceOrder: "reembolso-1",
  receiverEmail: "cliente@example.com",
  amount: 9990,
  urlCallBack: "https://tu-app.cl/api/flow/refund",
  commerceTrxId: "orden-1001",
});
const cb = await flow.refunds.verifyCallback(req); // consulta refund/getStatus
await flow.refunds.cancel(refund.token!);

// Clientes y cobro automático
const customer = await flow.customers.create({
  name: "Ana Pérez",
  email: "ana@example.com",
  externalId: "usr-1",
});
const reg = await flow.customers.register({
  customerId: customer.customerId,
  url_return: "https://tu-app.cl/card-return",
});
// Redirige a reg.redirectUrl y luego consulta flow.customers.getRegisterStatus(token)
await flow.customers.charge({
  customerId: customer.customerId,
  amount: 9990,
  subject: "Cobro mensual",
  commerceOrder: "orden-2001",
});

// Planes y suscripciones
await flow.plans.create({
  planId: "pro-mensual",
  name: "Pro Mensual",
  amount: 9990,
  interval: FlowPlanInterval.MONTHLY,
});
const sub = await flow.subscriptions.create({
  planId: "pro-mensual",
  customerId: customer.customerId,
});
await flow.subscriptions.cancel({
  subscriptionId: sub.subscriptionId,
  at_period_end: true,
});
```

### Cancelación, timeout por llamada y reintentos

Todos los métodos de `FlowClient` y sus recursos aceptan un objeto opcional `FlowRequestOptions` como último parámetro:

```ts
const controller = new AbortController();
const status = await flow.getPaymentStatus(token, {
  signal: controller.signal,
  timeoutMs: 5000,
  retries: 2, // solo aplica a llamadas GET
});
```

### Ejemplo: Next.js (App Router)

```ts
// lib/flow.ts
import "server-only";
import { FlowClient } from "flow-cl-node";

export const flow = new FlowClient({
  apiKey: process.env.FLOW_API_KEY!,
  secretKey: process.env.FLOW_SECRET_KEY!,
  environment: process.env.FLOW_ENV === "production" ? "production" : "sandbox",
});
```

```ts
// app/api/flow/confirm/route.ts
import { NextResponse } from "next/server";
import { FlowApiError, FlowError } from "flow-cl-node";
import { flow } from "@/lib/flow";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const { payment, paid } = await flow.verifyConfirmation(req, {
      expected: async (flowPayment) => {
        const order = await findOrder(flowPayment.commerceOrder);
        return { commerceOrder: order.id, amount: order.amount, currency: "CLP" };
      },
    });
    if (paid) {
      // await markOrderPaid(payment.commerceOrder, payment.flowOrder); // idempotente: ver "Idempotencia" arriba
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (
      err instanceof FlowError &&
      (err.code === "missing_token" || err.code === "payment_mismatch")
    ) {
      return NextResponse.json({ ok: false, code: err.code }, { status: 400 });
    }
    if (err instanceof FlowApiError && !err.isRetryable && err.status >= 400 && err.status < 500) {
      return NextResponse.json({ ok: false }, { status: 400 });
    }
    return NextResponse.json({ ok: false }, { status: 500 }); // Flow reintenta
  }
}
```

Ejemplos completos en [`examples/nextjs`](./examples/nextjs) y [`examples/express.ts`](./examples/express.ts).

### Otros endpoints

`request` hace cualquier llamada firmada, útil para endpoints que la librería aún no envuelve:

```ts
const res = await flow.request("POST", "coupon/create", {
  name: "PROMO10",
  percent_off: 10,
});
```

También se exportan `signParams(params, secretKey)` y `buildSignedParams(params, apiKey, secretKey)` por si quieres firmar a mano.

### Errores

Todos los errores son `FlowError`, con un `code` y el getter booleano `isRetryable`:

| `code` | Cuándo |
| --- | --- |
| `invalid_config` | Faltan credenciales u opciones inválidas |
| `invalid_params` | Parámetros inválidos (se valida antes de llamar a Flow) |
| `network_error` | No se pudo contactar a Flow (`isRetryable: true`) |
| `timeout` | Flow no respondió dentro de `timeoutMs` (`isRetryable: true`) |
| `aborted` | La petición fue cancelada mediante `AbortSignal` |
| `invalid_response` | Flow respondió algo inesperado |
| `api_error` | Flow respondió con status no 2xx (`FlowApiError`, con `status`, `flowCode`, `endpoint`, `body`, `hint` e `isRetryable` para 429/5xx) |
| `missing_token` | La confirmación o callback no traía token |
| `payment_mismatch` | El pago no coincide con `expected` |

```ts
import { FlowApiError } from "flow-cl-node";

try {
  await flow.createPayment(params);
} catch (err) {
  if (err instanceof FlowApiError) {
    console.error(err.status, err.flowCode, err.isRetryable, err.message);
  }
  throw err;
}
```

### Desarrollo

```bash
npm install
npm test            # vitest
npm run test:coverage
npm run lint        # eslint + typecheck + typecheck:examples
npm run build       # tsup -> dist/ (ESM + CJS + .d.ts)
npm run test:dist   # smoke test ESM + CJS sobre dist/
```

---

## English

### Features

- HMAC-SHA256 parameter signing, as specified by Flow.
- Payments: `payment/create`, `payment/createEmail`, `payment/getStatus`, `payment/getStatusExtended`, `payment/getStatusByCommerceId`, `payment/getStatusByFlowOrder` and `payment/getPayments`.
- Sub-resources: `flow.refunds` (`create`, `cancel`, `getStatus`, `verifyCallback`), `flow.customers` (`create`, `get`, `register`, `getRegisterStatus`, `unRegister`, `charge`), `flow.plans` (`create`, `get`, `list`) and `flow.subscriptions` (`create`, `get`, `list`, `cancel`).
- Confirmation (`urlConfirmation`) and return (`urlReturn`) verification by querying the real payment status from Flow, supporting static `expected` or an async resolver.
- `AbortSignal` cancellation, per-call `timeoutMs` and opt-in exponential backoff retries for `GET` requests.
- Sandbox and production environments, strict types and typed errors (`FlowError`, `FlowApiError` with `isRetryable`).
- Zero runtime dependencies: uses `node:crypto` and native `fetch`. ESM and CommonJS builds.

Requires **Node.js 18.17+**. It uses `node:crypto`, so it runs server-side (Node, the Next.js `nodejs` runtime, Express…), not in the browser or the Edge runtime.

### Install

```bash
npm install flow-cl-node
```

### Usage

```ts
import { FlowClient, isPaid } from "flow-cl-node";

const flow = new FlowClient({
  apiKey: process.env.FLOW_API_KEY!,
  secretKey: process.env.FLOW_SECRET_KEY!,
  environment: "production", // defaults to "sandbox"
  retries: 2, // optional: retries GET calls on 429/5xx/network/timeout
});

// 1. Create a payment and redirect the payer
const payment = await flow.createPayment({
  commerceOrder: "order-1001",
  subject: "Monthly plan",
  amount: 9990, // CLP must be an integer
  email: "customer@example.com",
  urlConfirmation: "https://your-app.com/api/flow/confirm",
  urlReturn: "https://your-app.com/api/flow/return",
});
redirect(payment.redirectUrl);

// 2. Query status, extended status or daily payments list
const status = await flow.getPaymentStatus(token);
await flow.getPaymentStatusExtended(token);
await flow.getPaymentStatusByCommerceOrder("order-1001");
await flow.getPaymentStatusByFlowOrder(123456);
await flow.getPayments({ date: "2026-01-15" });
isPaid(status); // status.status === 2

// 3. Verify a confirmation (webhook) with async DB lookup
const { payment: confirmed, paid } = await flow.verifyConfirmation(reqOrBody, {
  expected: async (p) => {
    const order = await findOrder(p.commerceOrder);
    return { commerceOrder: order.id, amount: order.amount, currency: "CLP" };
  },
});

// 4. Refunds, customers, plans and subscriptions
await flow.refunds.create({
  refundCommerceOrder: "ref-1001",
  receiverEmail: "customer@example.com",
  amount: 9990,
  urlCallBack: "https://your-app.com/api/flow/refund",
  commerceTrxId: "order-1001",
});
```

Flow posts only a `token` to `urlConfirmation`, and that request is **not signed**. `verifyConfirmation` never trusts it: it extracts the token and fetches the real status with a signed call. It accepts a web `Request` (Next.js App Router, Hono, Remix…), Express's `req.body`, `URLSearchParams`, a full URL or the raw form body.

Tips:

- With a web `Request`, `verifyConfirmation` / `extractFlowToken` **read and consume the body**; you cannot call `req.formData()` / `req.json()` / `req.text()` afterwards. Pass `req.clone()` if you need the body again.
- The default environment is `sandbox`. Sandbox and production keys differ: using production keys without `environment: "production"` (or vice versa) returns **401 "apiKey not found"**, and `FlowApiError#hint` says so.
- Make fulfillment **idempotent** per `flowOrder`: Flow may notify more than once, and the return URL may arrive before or after the confirmation. Mark the order paid in one atomic statement that only matches unpaid orders (`UPDATE ... WHERE id = $1 AND status <> 'paid'`, plus a `UNIQUE` index on `flow_order`), and send emails or update stock only when that statement changed a row. A repeated confirmation still gets a 2xx. See "Idempotencia" in the Spanish section for the full example.
- Return **2xx** after handling the notification, **4xx** on invalid tokens or `payment_mismatch`, and **5xx** on transient errors (`err.isRetryable`) so Flow retries.

See the Spanish section above, or [`examples/`](./examples), for full Next.js and Express examples. Every error is a `FlowError` with a `code` and `isRetryable` (see the table above); HTTP errors from Flow are `FlowApiError` with `status`, `flowCode`, `endpoint` and `body`. Use `flow.request(method, endpoint, params, options)` for any signed call this library does not wrap yet.

## Contribuir / Contributing

Issues y PRs son bienvenidos. Corre `npm run lint && npm test && npm run build && npm run test:dist` antes de abrir un PR.
Issues and PRs are welcome. Run `npm run lint && npm test && npm run build && npm run test:dist` before opening a PR.

## Licencia / License

[MIT](./LICENSE)
