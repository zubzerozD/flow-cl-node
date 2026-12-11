import { FlowError } from "../errors.js";
import type {
  ChargeCustomerParams,
  CreateCustomerParams,
  FlowCustomer,
  FlowPaymentStatus,
  FlowRequestOptions,
  RegisterCustomerParams,
  RegisterCustomerResponse,
  RegisterCustomerResult,
} from "../types.js";
import {
  mergeDefinedParams,
  requireHttpUrl,
  requireNonEmpty,
  requirePositiveAmount,
  serializeOptional,
} from "../validation.js";
import type { FlowRequester } from "./base.js";

/** Operaciones sobre clientes y cobros automáticos (`customer/*`). */
export class FlowCustomersResource {
  readonly #client: FlowRequester;

  constructor(client: FlowRequester) {
    this.#client = client;
  }

  /** Crea un cliente en Flow (`customer/create`). */
  async create(
    params: CreateCustomerParams,
    options?: FlowRequestOptions,
  ): Promise<FlowCustomer> {
    const body = mergeDefinedParams(params.extraParams, {
      name: requireNonEmpty("name", params.name),
      email: requireNonEmpty("email", params.email),
      externalId: requireNonEmpty("externalId", params.externalId),
    });
    return this.#client.request<FlowCustomer>("POST", "customer/create", body, options);
  }

  /** Obtiene los datos de un cliente por `customerId` (`customer/get`). */
  async get(customerId: string, options?: FlowRequestOptions): Promise<FlowCustomer> {
    return this.#client.request<FlowCustomer>(
      "GET",
      "customer/get",
      { customerId: requireNonEmpty("customerId", customerId) },
      options,
    );
  }

  /**
   * Inicia el registro de tarjeta de un cliente (`customer/register`).
   * Redirige al cliente a `redirectUrl`.
   */
  async register(
    params: RegisterCustomerParams,
    options?: FlowRequestOptions,
  ): Promise<RegisterCustomerResult> {
    const body = mergeDefinedParams(params.extraParams, {
      customerId: requireNonEmpty("customerId", params.customerId),
      url_return: requireHttpUrl("url_return", params.url_return),
    });
    const data = await this.#client.request<RegisterCustomerResponse>(
      "POST",
      "customer/register",
      body,
      options,
    );
    if (!data || typeof data.url !== "string" || typeof data.token !== "string") {
      throw new FlowError(
        "invalid_response",
        "Flow no devolvió url/token al registrar el cliente.",
      );
    }
    return {
      url: data.url,
      token: data.token,
      redirectUrl: `${data.url}?token=${encodeURIComponent(data.token)}`,
    };
  }

  /** Consulta el resultado del registro de tarjeta (`customer/getRegisterStatus`). */
  async getRegisterStatus(token: string, options?: FlowRequestOptions): Promise<FlowCustomer> {
    return this.#client.request<FlowCustomer>(
      "GET",
      "customer/getRegisterStatus",
      { token: requireNonEmpty("token", token) },
      options,
    );
  }

  /** Elimina el registro de tarjeta de un cliente (`customer/unRegister`). */
  async unRegister(customerId: string, options?: FlowRequestOptions): Promise<FlowCustomer> {
    return this.#client.request<FlowCustomer>(
      "POST",
      "customer/unRegister",
      { customerId: requireNonEmpty("customerId", customerId) },
      options,
    );
  }

  /** Efectúa un cargo automático a un cliente con tarjeta registrada (`customer/charge`). */
  async charge(
    params: ChargeCustomerParams,
    options?: FlowRequestOptions,
  ): Promise<FlowPaymentStatus> {
    const customerId = requireNonEmpty("customerId", params.customerId);
    const subject = requireNonEmpty("subject", params.subject);
    const commerceOrder = requireNonEmpty("commerceOrder", params.commerceOrder);
    const currency =
      params.currency !== undefined
        ? requireNonEmpty("currency", params.currency).toUpperCase()
        : "CLP";
    const amount = requirePositiveAmount(params.amount, currency);
    const optionals = serializeOptional(params.optionals);

    const body = mergeDefinedParams(params.extraParams, {
      customerId,
      amount,
      subject,
      commerceOrder,
      currency,
      optionals,
    });
    return this.#client.request<FlowPaymentStatus>("POST", "customer/charge", body, options);
  }
}
