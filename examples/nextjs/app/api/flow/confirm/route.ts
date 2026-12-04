// app/api/flow/confirm/route.ts: urlConfirmation (Flow → servidor).
import { NextResponse } from "next/server";
import { FlowError } from "flow-cl-node";
import { flow } from "@/lib/flow";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    // No se confía en el cuerpo: se consulta el estado real a Flow con una llamada firmada.
    const { payment, paid } = await flow.verifyConfirmation(req);
    if (paid) {
      // Acredita de forma idempotente (p. ej. UNIQUE sobre payment.flowOrder).
      // await markOrderPaid(payment.commerceOrder, payment.flowOrder);
    }
    return NextResponse.json({ ok: true, status: payment.status });
  } catch (err) {
    if (err instanceof FlowError && err.code === "missing_token") {
      return NextResponse.json({ ok: false }, { status: 400 });
    }
    console.error("[flow confirm]", err);
    // 500 para que Flow reintente la notificación.
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
