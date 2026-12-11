import { extractFlowToken } from "../confirmation.js";
import { FlowError } from "../errors.js";
import type {
  ConfirmationInput,
  CreateRefundParams,
  FlowRefundCallback,
  FlowRefundStatus,
  FlowRequestOptions,
} from "../types.js";
import {
  mergeDefinedParams,
  requireHttpUrl,
  requireNonEmpty,
  requirePositiveAmount,
  requirePositiveInt,
} from "../validation.js";
import type { FlowRequester } from "./base.js";

/** Operaciones sobre reembolsos (`refund/*`). */
export class FlowRefundsResource {
  readonly #client: FlowRequester;

  constructor(client: FlowRequester) {
    this.#client = client;
  }

  /** Crea una orden de reembolso (`refund/create`). */
  async create(
    params: CreateRefundParams,
    options?: FlowRequestOptions,
  ): Promise<FlowRefundStatus> {
    const refundCommerceOrder = requireNonEmpty("refundCommerceOrder", params.refundCommerceOrder);
    const receiverEmail = requireNonEmpty("receiverEmail", params.receiverEmail);
    const amount = requirePositiveAmount(params.amount, "");
    const urlCallBack = requireHttpUrl("urlCallBack", params.urlCallBack);

    const commerceTrxId =
      params.commerceTrxId !== undefined
        ? requireNonEmpty("commerceTrxId", params.commerceTrxId)
        : undefined;
    const flowTrxId =
      params.flowTrxId !== undefined
        ? typeof params.flowTrxId === "number"
          ? requirePositiveInt("flowTrxId", params.flowTrxId)
          : requireNonEmpty("flowTrxId", params.flowTrxId)
        : undefined;

    if (commerceTrxId === undefined && flowTrxId === undefined) {
      throw new FlowError(
        "invalid_params",
        'Debes indicar "commerceTrxId" o "flowTrxId" para crear un reembolso.',
      );
    }

    const body = mergeDefinedParams(params.extraParams, {
      refundCommerceOrder,
      receiverEmail,
      amount,
      urlCallBack,
      commerceTrxId,
      flowTrxId,
    });

    return this.#client.request<FlowRefundStatus>("POST", "refund/create", body, options);
  }

  /** Cancela un reembolso pendiente (`refund/cancel`). */
  async cancel(token: string, options?: FlowRequestOptions): Promise<FlowRefundStatus> {
    return this.#client.request<FlowRefundStatus>(
      "POST",
      "refund/cancel",
      { token: requireNonEmpty("token", token) },
      options,
    );
  }

  /** Consulta el estado de un reembolso por su token (`refund/getStatus`). */
  async getStatus(token: string, options?: FlowRequestOptions): Promise<FlowRefundStatus> {
    return this.#client.request<FlowRefundStatus>(
      "GET",
      "refund/getStatus",
      { token: requireNonEmpty("token", token) },
      options,
    );
  }

  /**
   * Extrae el token del callback `urlCallBack` de un reembolso y consulta
   * su estado real con una llamada firmada a `refund/getStatus`.
   */
  async verifyCallback(
    input: ConfirmationInput,
    options?: FlowRequestOptions,
  ): Promise<FlowRefundCallback> {
    const token = await extractFlowToken(input);
    if (!token) {
      throw new FlowError(
        "missing_token",
        "La notificación de reembolso de Flow no trae un token válido.",
      );
    }
    const refund = await this.getStatus(token, options);
    return { token, refund };
  }
}
