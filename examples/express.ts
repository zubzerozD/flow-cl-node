// Ejemplo Express. Ejecutar: npm i express flow-cl-node && npx tsx examples/express.ts
import express from "express";
import { FlowClient, FlowError } from "flow-cl-node";

const flow = new FlowClient({
  apiKey: process.env.FLOW_API_KEY!,
  secretKey: process.env.FLOW_SECRET_KEY!,
  environment: process.env.FLOW_ENV === "production" ? "production" : "sandbox",
});

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const app = express();
// Flow envía la confirmación como application/x-www-form-urlencoded.
app.use(express.urlencoded({ extended: false }));
app.use(express.json());

app.post("/checkout", async (_req, res) => {
  const commerceOrder = `order-${Date.now()}`; // usa el id de tu base de datos
  const payment = await flow.createPayment({
    commerceOrder,
    subject: "Plan mensual",
    amount: 9990,
    email: "cliente@example.com",
    urlConfirmation: `${BASE_URL}/flow/confirm`,
    urlReturn: `${BASE_URL}/flow/return`,
  });
  res.redirect(303, payment.redirectUrl);
});

// urlConfirmation: Flow → tu servidor.
app.post("/flow/confirm", async (req, res) => {
  try {
    const { payment, paid } = await flow.verifyConfirmation(req.body);
    if (paid) {
      // Acredita de forma idempotente usando payment.flowOrder / payment.commerceOrder.
    }
    res.status(200).send("OK");
  } catch (err) {
    if (err instanceof FlowError && err.code === "missing_token") {
      res.status(400).send("missing token");
      return;
    }
    console.error(err);
    res.status(500).send("error"); // Flow reintentará
  }
});

// urlReturn: el navegador vuelve aquí (GET o POST con token).
app.all("/flow/return", async (req, res) => {
  const input = req.method === "POST" ? req.body : req.query;
  try {
    const { paid } = await flow.verifyConfirmation(input);
    res.redirect(303, paid ? "/gracias" : "/pago-pendiente");
  } catch {
    res.redirect(303, "/pago-fallido");
  }
});

app.listen(3000, () => console.log(`Escuchando en ${BASE_URL}`));
