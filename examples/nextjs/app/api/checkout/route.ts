// app/api/checkout/route.ts: crea la orden y redirige a Flow.
import { NextResponse } from "next/server";
import { flow } from "@/lib/flow";

export const runtime = "nodejs";

export async function POST(req: Request) {
  // Detrás de un reverse proxy o contenedor, req.url puede traer localhost. Define APP_URL en producción.
  const appUrl = (process.env.APP_URL ?? new URL(req.url).origin).replace(/\/+$/, "");
  const commerceOrder = crypto.randomUUID(); // guarda esta orden y su monto en tu base de datos antes

  const payment = await flow.createPayment({
    commerceOrder,
    subject: "Plan mensual",
    amount: 9990,
    email: "cliente@example.com",
    urlConfirmation: `${appUrl}/api/flow/confirm`,
    urlReturn: `${appUrl}/api/flow/return`,
  });

  return NextResponse.redirect(payment.redirectUrl, 303);
}
