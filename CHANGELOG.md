# Changelog

## 0.2.0

- Resiliencia y control de peticiones:
  - Captura timeouts al leer el cuerpo (`res.text()`) como `FlowError("timeout")`.
  - Soporte de `AbortSignal`, `timeoutMs` y `retries` por llamada en `FlowRequestOptions`.
  - Reintentos opt-in (`retries` y `retryDelayMs` en `FlowClientOptions`) con backoff exponencial y respeto de `Retry-After`, aplicados únicamente a llamadas `GET`.
  - Propiedad `isRetryable` en `FlowError` y `FlowApiError`, y nuevo código de error `"aborted"`.
  - Header `User-Agent` configurable (`flow-cl-node/0.2.0` por defecto, o `false` para omitirlo).
- Correcciones en `confirmation.ts` y `createPayment`:
  - `extractFlowToken` soporta URLs relativas en `Request`, `Content-Type` en mayúsculas, `POST` sin `Content-Type` o `text/plain`, y strings que contengan URLs completas o JSON.
  - `assertPaymentMatches` valida montos numéricos sin convertir `""` o `null` en `0`.
  - `verifyConfirmation` acepta `expected` como función síncrona o asíncrona.
  - `createPayment` valida `urlConfirmation` y `urlReturn` como URLs `http`/`https` y evita pisar `extraParams` con valores `undefined`.
- Nuevos endpoints y sub-recursos en `FlowClient`:
  - Pagos: `createEmailPayment`, `getPaymentStatusExtended` y `getPayments`.
  - Reembolsos (`flow.refunds`): `create`, `cancel`, `getStatus` y `verifyCallback`.
  - Clientes (`flow.customers`): `create`, `get`, `register`, `getRegisterStatus`, `unRegister` y `charge`.
  - Planes (`flow.plans`): `create`, `get` y `list` (con constante `FlowPlanInterval`).
  - Suscripciones (`flow.subscriptions`): `create`, `get`, `list` y `cancel`.
- Calidad, ejemplos y CI:
  - Ejemplos de Next.js y Express actualizados con `APP_URL`, validación de monto vía `expected` async y manejo de errores 4xx vs 5xx reintentables, además de typecheck dedicado (`npm run typecheck:examples`).
  - Cobertura con `@vitest/coverage-v8`, smoke test ESM + CJS sobre `dist/` (`npm run test:dist`) y matriz de CI ampliada con Node 24.

## 0.1.1

- `FlowApiError` trae `hint` (y lo agrega al mensaje) cuando Flow responde 401 o un error de
  apiKey/firma: sugiere revisar que `environment` coincida con las keys (sandbox vs producción).
- README: `verifyConfirmation` / `extractFlowToken` consumen el body de un `Request`; usar
  `req.clone()` si se necesita leerlo de nuevo. Nota sobre el ambiente por defecto (`sandbox`).

## 0.1.0

- Primera versión / First release.
- `FlowClient` con `createPayment`, `getPaymentStatus`, `getPaymentStatusByCommerceOrder`,
  `getPaymentStatusByFlowOrder`, `verifyConfirmation` y `request` genérico.
- Firma HMAC-SHA256 (`signParams`, `buildSignedParams`).
- Helpers `extractFlowToken`, `isPaid`, `isPending`, `isFailed`, `assertPaymentMatches`.
- Errores tipados `FlowError` / `FlowApiError`.
- ESM + CJS, tipos incluidos, cero dependencias en runtime.
