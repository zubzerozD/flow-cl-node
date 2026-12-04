# Changelog

## 0.1.0

- Primera versión / First release.
- `FlowClient` con `createPayment`, `getPaymentStatus`, `getPaymentStatusByCommerceOrder`,
  `getPaymentStatusByFlowOrder`, `verifyConfirmation` y `request` genérico.
- Firma HMAC-SHA256 (`signParams`, `buildSignedParams`).
- Helpers `extractFlowToken`, `isPaid`, `isPending`, `isFailed`, `assertPaymentMatches`.
- Errores tipados `FlowError` / `FlowApiError`.
- ESM + CJS, tipos incluidos, cero dependencias en runtime.
