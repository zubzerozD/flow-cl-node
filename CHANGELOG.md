# Changelog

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
