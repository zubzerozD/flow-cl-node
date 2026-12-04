// app/api/checkout/route.ts: crea la orden y redirige a Flow.
import { NextResponse } from "next/server";
import { flow } from "@/lib/flow";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const origin = new URL(req.url).origin;
  const commerceOrder = crypto.randomUUID(); // guarda esta orden en tu base de datos antes

  const payment = await flow.createPayment({
    commerceOrder,
    subject: "Plan mensual",
    amount: 9990,
    email: "cliente@example.com",
    urlConfirmation: `${origin}/api/flow/confirm`,
    urlReturn: `${origin}/api/flow/return`,
  });

  return NextResponse.redirect(payment.redirectUrl, 303);
}
