import type { HttpMethod } from "../client.js";
import type { FlowParams, FlowRequestOptions } from "../types.js";

/** Interfaz mínima de transporte usada por los sub-recursos de `FlowClient`. */
export interface FlowRequester {
  request<T>(
    method: HttpMethod,
    endpoint: string,
    params?: FlowParams,
    options?: FlowRequestOptions,
  ): Promise<T>;
}
