// src/lib/flow.ts: instancia única del cliente (solo servidor).
import "server-only";
import { FlowClient } from "flow-cl-node";

export const flow = new FlowClient({
  apiKey: process.env.FLOW_API_KEY!,
  secretKey: process.env.FLOW_SECRET_KEY!,
  environment: process.env.FLOW_ENV === "production" ? "production" : "sandbox",
});
