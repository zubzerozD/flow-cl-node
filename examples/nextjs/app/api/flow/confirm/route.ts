// app/api/flow/confirm/route.ts: urlConfirmation (Flow -> servidor).
import { NextResponse } from "next/server";
import { FlowApiError, FlowError } from "flow-cl-node";
import { flow } from "@/lib/flow";

export const runtime = "nodejs";

// Reemplaza por una consulta real a tu base de datos.
async function findOrderByCommerceOrder(commerceOrder: string) {
  return { commerceOrder, amount: 9990, currency: "CLP" };
}

export async function POST(req: Request) {
  try {
    // No se confía en el cuerpo: se consulta el estado real a Flow y se valida contra tu orden.
    const { payment, paid } = await flow.verifyConfirmation(req, {
      expected: async (flowPayment) => {
        const order = await findOrderByCommerceOrder(flowPayment.commerceOrder);
        return {
          commerceOrder: order.commerceOrder,
          amount: order.amount,
          currency: order.currency,
        };
      },
    });
    if (paid) {
      // Acredita de forma idempotente (p. ej. UNIQUE sobre payment.flowOrder).
      // await markOrderPaid(payment.commerceOrder, payment.flowOrder);
    }
    return NextResponse.json({ ok: true, status: payment.status });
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
    console.error("[flow confirm]", err);
    // 500 para que Flow reintente la notificación ante errores de red, 5xx o base de datos.
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
