import { FlowError } from "../errors.js";
import type {
  CancelSubscriptionParams,
  CreateSubscriptionParams,
  FlowPaginatedList,
  FlowRequestOptions,
  FlowSubscription,
  ListSubscriptionsParams,
} from "../types.js";
import {
  mergeDefinedParams,
  requireDateYmd,
  requireNonEmpty,
  requireNonNegativeInt,
  requirePositiveInt,
} from "../validation.js";
import type { FlowRequester } from "./base.js";

/** Operaciones sobre suscripciones (`subscription/*`). */
export class FlowSubscriptionsResource {
  readonly #client: FlowRequester;

  constructor(client: FlowRequester) {
    this.#client = client;
  }

  /** Crea una suscripción de un cliente a un plan (`subscription/create`). */
  async create(
    params: CreateSubscriptionParams,
    options?: FlowRequestOptions,
  ): Promise<FlowSubscription> {
    const planId = requireNonEmpty("planId", params.planId);
    const customerId = requireNonEmpty("customerId", params.customerId);
    const subscription_start =
      params.subscription_start !== undefined
        ? requireDateYmd("subscription_start", params.subscription_start)
        : undefined;
    const couponId =
      params.couponId !== undefined
        ? requirePositiveInt("couponId", params.couponId)
        : undefined;
    const trial_period_days =
      params.trial_period_days !== undefined
        ? requireNonNegativeInt("trial_period_days", params.trial_period_days)
        : undefined;
    const periods_number =
      params.periods_number !== undefined
        ? requirePositiveInt("periods_number", params.periods_number)
        : undefined;

    const body = mergeDefinedParams(params.extraParams, {
      planId,
      customerId,
      subscription_start,
      couponId,
      trial_period_days,
      periods_number,
    });
    return this.#client.request<FlowSubscription>("POST", "subscription/create", body, options);
  }

  /** Obtiene una suscripción por su `subscriptionId` (`subscription/get`). */
  async get(subscriptionId: string, options?: FlowRequestOptions): Promise<FlowSubscription> {
    return this.#client.request<FlowSubscription>(
      "GET",
      "subscription/get",
      { subscriptionId: requireNonEmpty("subscriptionId", subscriptionId) },
      options,
    );
  }

  /** Lista las suscripciones asociadas a un plan (`subscription/list`). */
  async list(
    params: ListSubscriptionsParams,
    options?: FlowRequestOptions,
  ): Promise<FlowPaginatedList<FlowSubscription>> {
    const planId = requireNonEmpty("planId", params.planId);
    const start =
      params.start !== undefined ? requireNonNegativeInt("start", params.start) : undefined;
    let limit: number | undefined;
    if (params.limit !== undefined) {
      limit = requirePositiveInt("limit", params.limit);
      if (limit > 100) {
        throw new FlowError("invalid_params", '"limit" debe estar entre 1 y 100.');
      }
    }
    const status =
      params.status !== undefined ? requireNonNegativeInt("status", params.status) : undefined;

    return this.#client.request<FlowPaginatedList<FlowSubscription>>(
      "GET",
      "subscription/list",
      {
        planId,
        start,
        limit,
        filter: params.filter,
        status,
      },
      options,
    );
  }

  /** Cancela una suscripción inmediatamente o al fin del periodo (`subscription/cancel`). */
  async cancel(
    params: CancelSubscriptionParams,
    options?: FlowRequestOptions,
  ): Promise<FlowSubscription> {
    const subscriptionId = requireNonEmpty("subscriptionId", params.subscriptionId);
    const rawFlag = params.at_period_end;
    if (typeof rawFlag !== "boolean" && rawFlag !== 0 && rawFlag !== 1) {
      throw new FlowError(
        "invalid_params",
        '"at_period_end" debe ser booleano, 0 o 1.',
      );
    }
    const at_period_end = rawFlag === true || rawFlag === 1 ? 1 : 0;

    return this.#client.request<FlowSubscription>(
      "POST",
      "subscription/cancel",
      { subscriptionId, at_period_end },
      options,
    );
  }
}
