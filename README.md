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
- `payment/create`, `payment/getStatus`, `payment/getStatusByCommerceId` y `payment/getStatusByFlowOrder`.
- Verificación de confirmaciones (`urlConfirmation`) y retornos (`urlReturn`) consultando el estado real a Flow.
- Sandbox y producción.
- Tipos estrictos, errores tipados (`FlowError`, `FlowApiError`).
- Cero dependencias en runtime: usa `node:crypto` y `fetch` nativo.
- ESM y CommonJS.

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

Obtén tu `apiKey` y `secretKey` en Flow → *Mis datos* → *Integración*. Para pruebas crea una cuenta en [sandbox.flow.cl](https://sandbox.flow.cl).

```ts
import { FlowClient } from "flow-cl-node";

const flow = new FlowClient({
  apiKey: process.env.FLOW_API_KEY!,
  secretKey: process.env.FLOW_SECRET_KEY!,
  environment: "sandbox", // "sandbox" (por defecto) | "production"
  // timeoutMs: 15000,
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

### Consultar el estado

```ts
import { FlowPaymentStatusCode, isPaid } from "flow-cl-node";

const status = await flow.getPaymentStatus(token);
const byOrder = await flow.getPaymentStatusByCommerceOrder("orden-1001");
const byFlowOrder = await flow.getPaymentStatusByFlowOrder(123456);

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
  // opcional: lanza FlowError("payment_mismatch") si no coincide
  expected: { commerceOrder: "orden-1001", amount: 9990, currency: "CLP" },
});
```

`input` puede ser un `Request` web (Next.js App Router, Hono, Remix…), el `req.body` de Express, `URLSearchParams` o el cuerpo crudo. Si solo necesitas el token, usa `extractFlowToken(input)`.

> **Ojo: con un `Request`, `verifyConfirmation` (y `extractFlowToken`) leen y consumen el body.** Después no puedes volver a llamar a `req.formData()`, `req.json()` ni `req.text()`. Si necesitas el body para otra cosa, pasa una copia: `verifyConfirmation(req.clone())`. O léelo tú primero y entrega el texto: `const raw = await req.text(); await flow.verifyConfirmation(raw);`.

Buenas prácticas:

- **Idempotencia**: Flow puede notificar más de una vez, y `urlReturn` puede llegar antes o después de la confirmación. Acredita una sola vez por `flowOrder` (por ejemplo, con un índice `UNIQUE`).
- Responde **2xx** cuando procesaste la notificación y **5xx** si falló algo, para que Flow reintente.
- Compara monto y orden con lo que guardaste (`expected`).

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
import { FlowError } from "flow-cl-node";
import { flow } from "@/lib/flow";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const { payment, paid } = await flow.verifyConfirmation(req);
    if (paid) {
      // await markOrderPaid(payment.commerceOrder, payment.flowOrder); // idempotente
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof FlowError && err.code === "missing_token") {
      return NextResponse.json({ ok: false }, { status: 400 });
    }
    return NextResponse.json({ ok: false }, { status: 500 }); // Flow reintenta
  }
}
```

```ts
// app/api/flow/return/route.ts
import { NextResponse } from "next/server";
import { flow } from "@/lib/flow";

export const runtime = "nodejs";

async function handle(req: Request) {
  const origin = new URL(req.url).origin;
  try {
    const { paid } = await flow.verifyConfirmation(req);
    return NextResponse.redirect(`${origin}/billing?status=${paid ? "approved" : "pending"}`, 303);
  } catch {
    return NextResponse.redirect(`${origin}/billing?status=pending`, 303);
  }
}

export const GET = handle;
export const POST = handle;
```

Ejemplo completo (incluye checkout) en [`examples/nextjs`](./examples/nextjs).

### Ejemplo: Express

```ts
import express from "express";
import { FlowClient } from "flow-cl-node";

const flow = new FlowClient({
  apiKey: process.env.FLOW_API_KEY!,
  secretKey: process.env.FLOW_SECRET_KEY!,
});

const app = express();
app.use(express.urlencoded({ extended: false })); // Flow envía form-urlencoded

app.post("/checkout", async (_req, res) => {
  const payment = await flow.createPayment({
    commerceOrder: "orden-1001",
    subject: "Plan mensual",
    amount: 9990,
    email: "cliente@example.com",
    urlConfirmation: "https://tu-app.cl/flow/confirm",
    urlReturn: "https://tu-app.cl/flow/return",
  });
  res.redirect(303, payment.redirectUrl);
});

app.post("/flow/confirm", async (req, res) => {
  try {
    const { payment, paid } = await flow.verifyConfirmation(req.body);
    if (paid) { /* acreditar de forma idempotente */ }
    res.sendStatus(200);
  } catch {
    res.sendStatus(500);
  }
});

app.listen(3000);
```

Ejemplo completo en [`examples/express.ts`](./examples/express.ts).

### Otros endpoints

`request` hace cualquier llamada firmada, útil para endpoints que la librería aún no envuelve:

```ts
const refund = await flow.request("POST", "refund/create", {
  refundCommerceOrder: "reembolso-1",
  receiverEmail: "cliente@example.com",
  amount: 9990,
  urlCallBack: "https://tu-app.cl/flow/refund",
  commerceTrxId: "orden-1001",
});
```

También se exportan `signParams(params, secretKey)` y `buildSignedParams(params, apiKey, secretKey)` por si quieres firmar a mano.

### Errores

Todos los errores son `FlowError`, con un `code`:

| `code` | Cuándo |
| --- | --- |
| `invalid_config` | Faltan credenciales u opciones inválidas |
| `invalid_params` | Parámetros inválidos (se valida antes de llamar a Flow) |
| `network_error` | No se pudo contactar a Flow |
| `timeout` | Flow no respondió dentro de `timeoutMs` |
| `invalid_response` | Flow respondió algo inesperado |
| `api_error` | Flow respondió con status no 2xx (`FlowApiError`, con `status`, `flowCode`, `endpoint`, `body` y, si aplica, `hint`) |
| `missing_token` | La confirmación no traía token |
| `payment_mismatch` | El pago no coincide con `expected` |

```ts
import { FlowApiError } from "flow-cl-node";

try {
  await flow.createPayment(params);
} catch (err) {
  if (err instanceof FlowApiError) {
    console.error(err.status, err.flowCode, err.message);
  }
  throw err;
}
```

### Desarrollo

```bash
npm install
npm test        # vitest
npm run lint    # eslint + tsc
npm run build   # tsup → dist/ (ESM + CJS + .d.ts)
```

---

## English

### Features

- HMAC-SHA256 parameter signing, as specified by Flow.
- `payment/create`, `payment/getStatus`, `payment/getStatusByCommerceId` and `payment/getStatusByFlowOrder`.
- Confirmation (`urlConfirmation`) and return (`urlReturn`) verification by querying the real payment status from Flow.
- Sandbox and production environments.
- Strict types and typed errors (`FlowError`, `FlowApiError`).
- Zero runtime dependencies: uses `node:crypto` and native `fetch`.
- ESM and CommonJS builds.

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

// 2. Query status by token, commerce order or Flow order
const status = await flow.getPaymentStatus(token);
await flow.getPaymentStatusByCommerceOrder("order-1001");
await flow.getPaymentStatusByFlowOrder(123456);
isPaid(status); // status.status === 2

// 3. Verify a confirmation (webhook)
const { payment: confirmed, paid } = await flow.verifyConfirmation(reqOrBody, {
  expected: { commerceOrder: "order-1001", amount: 9990 },
});
```

Flow posts only a `token` to `urlConfirmation`, and that request is **not signed**. `verifyConfirmation` never trusts it: it extracts the token and fetches the real status with a signed call. It accepts a web `Request` (Next.js App Router, Hono, Remix…), Express's `req.body`, `URLSearchParams` or the raw form body.

Tips:

- With a web `Request`, `verifyConfirmation` / `extractFlowToken` **read and consume the body**; you cannot call `req.formData()` / `req.json()` / `req.text()` afterwards. Pass `req.clone()` if you need the body again.
- The default environment is `sandbox`. Sandbox and production keys differ: using production keys without `environment: "production"` (or vice versa) returns **401 "apiKey not found"**, and `FlowApiError#hint` says so.
- Make fulfillment **idempotent** per `flowOrder`: Flow may notify more than once, and the return URL may arrive before or after the confirmation.
- Return **2xx** after handling the notification and **5xx** on failure so Flow retries.

See the Spanish section above, or [`examples/`](./examples), for full Next.js and Express examples. Every error is a `FlowError` with a `code` (see the table above); HTTP errors from Flow are `FlowApiError` with `status`, `flowCode`, `endpoint` and `body`. Use `flow.request(method, endpoint, params)` for any signed call this library does not wrap yet.

## Contribuir / Contributing

Issues y PRs son bienvenidos. Corre `npm run lint && npm test` antes de abrir un PR.
Issues and PRs are welcome. Run `npm run lint && npm test` before opening a PR.

## Licencia / License

[MIT](./LICENSE)
