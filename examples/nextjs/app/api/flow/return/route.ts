// app/api/flow/return/route.ts: urlReturn (el navegador vuelve aquí).
import { NextResponse } from "next/server";
import { isFailed } from "flow-cl-node";
import { flow } from "@/lib/flow";

export const runtime = "nodejs";

async function handle(req: Request) {
  const appUrl = (process.env.APP_URL ?? new URL(req.url).origin).replace(/\/+$/, "");
  try {
    const { payment, paid } = await flow.verifyConfirmation(req);
    const status = paid ? "approved" : isFailed(payment) ? "failure" : "pending";
    // 303 para que el navegador cargue la página con GET.
    return NextResponse.redirect(`${appUrl}/billing?status=${status}`, 303);
  } catch {
    return NextResponse.redirect(`${appUrl}/billing?status=pending`, 303);
  }
}

export const GET = handle;
export const POST = handle;
