import { FlowError } from "../errors.js";
import type {
  CreatePlanParams,
  FlowPaginatedList,
  FlowPlan,
  FlowRequestOptions,
  ListPlansParams,
} from "../types.js";
import {
  mergeDefinedParams,
  requireHttpUrl,
  requireNonEmpty,
  requireNonNegativeInt,
  requirePositiveAmount,
  requirePositiveInt,
} from "../validation.js";
import type { FlowRequester } from "./base.js";

const VALID_INTERVALS = new Set([1, 2, 3, 4]);

/** Operaciones sobre planes de suscripción (`plans/*`). */
export class FlowPlansResource {
  readonly #client: FlowRequester;

  constructor(client: FlowRequester) {
    this.#client = client;
  }

  /** Crea un plan de suscripción (`plans/create`). */
  async create(params: CreatePlanParams, options?: FlowRequestOptions): Promise<FlowPlan> {
    const planId = requireNonEmpty("planId", params.planId);
    const name = requireNonEmpty("name", params.name);
    const currency =
      params.currency !== undefined
        ? requireNonEmpty("currency", params.currency).toUpperCase()
        : "CLP";
    const amount = requirePositiveAmount(params.amount, currency);
    if (!VALID_INTERVALS.has(params.interval)) {
      throw new FlowError(
        "invalid_params",
        '"interval" debe ser 1 (diario), 2 (semanal), 3 (mensual) o 4 (anual).',
      );
    }

    const interval_count =
      params.interval_count !== undefined
        ? requirePositiveInt("interval_count", params.interval_count)
        : undefined;
    const trial_period_days =
      params.trial_period_days !== undefined
        ? requireNonNegativeInt("trial_period_days", params.trial_period_days)
        : undefined;
    const days_until_due =
      params.days_until_due !== undefined
        ? requireNonNegativeInt("days_until_due", params.days_until_due)
        : undefined;
    const periods_number =
      params.periods_number !== undefined
        ? requirePositiveInt("periods_number", params.periods_number)
        : undefined;
    const urlCallback =
      params.urlCallback !== undefined
        ? requireHttpUrl("urlCallback", params.urlCallback)
        : undefined;

    const body = mergeDefinedParams(params.extraParams, {
      planId,
      name,
      currency,
      amount,
      interval: params.interval,
      interval_count,
      trial_period_days,
      days_until_due,
      periods_number,
      urlCallback,
    });
    return this.#client.request<FlowPlan>("POST", "plans/create", body, options);
  }

  /** Obtiene los detalles de un plan por su `planId` (`plans/get`). */
  async get(planId: string, options?: FlowRequestOptions): Promise<FlowPlan> {
    return this.#client.request<FlowPlan>(
      "GET",
      "plans/get",
      { planId: requireNonEmpty("planId", planId) },
      options,
    );
  }

  /** Lista los planes del comercio (`plans/list`). */
  async list(
    params: ListPlansParams = {},
    options?: FlowRequestOptions,
  ): Promise<FlowPaginatedList<FlowPlan>> {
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

    return this.#client.request<FlowPaginatedList<FlowPlan>>(
      "GET",
      "plans/list",
      {
        start,
        limit,
        filter: params.filter,
        status,
      },
      options,
    );
  }
}
