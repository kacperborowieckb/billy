import { Data, Effect, Schema } from "effect";

import {
  costLimitWindows,
  unlimited,
} from "../src/cost-limit/cost-limit-setting.ts";
import type {
  CostLimitWindow,
  LimitSetting,
} from "../src/cost-limit/cost-limit-setting.ts";
import { CostLimitsResponseSchema } from "../src/edge/operator-contract.ts";
import type { CostLimitsResponse } from "../src/edge/operator-contract.ts";
import { CostLimitFlagInvalid } from "./cost-limit-flag-invalid.ts";
import { operatorGet, operatorPost } from "./operator-request.ts";

export class CostLimitNotAnswered extends Data.TaggedError(
  "CostLimitNotAnswered"
)<{
  readonly status: number;
  readonly detail: string;
}> {
  override get message() {
    return `The Worker did not give the cost limits (${this.status}): ${this.detail}`;
  }
}

const decodeAnswer = Schema.decodeUnknownSync(
  Schema.fromJsonString(CostLimitsResponseSchema)
);

const answerOf = Effect.fnUntraced(function* answerOf(response: Response) {
  const body = yield* Effect.promise(() => response.text());
  if (response.status !== 200) {
    return yield* new CostLimitNotAnswered({
      status: response.status,
      detail: body,
    });
  }
  return decodeAnswer(body);
});

interface Instance {
  readonly workerUrl: string;
  readonly token: string;
  readonly ownerId: string;
}

export const readCostLimits = ({ workerUrl, token, ownerId }: Instance) =>
  operatorGet({
    workerUrl,
    path: "/operator/cost-limits",
    token,
    query: { ownerId },
  }).pipe(Effect.flatMap(answerOf));

export const defaultLimit = "default";

const WindowFlagSchema = Schema.Literals(costLimitWindows);

const LimitFlagSchema = Schema.Union([
  Schema.Literal(defaultLimit),
  Schema.Literal(unlimited),
  Schema.NumberFromString.check(
    Schema.isFinite(),
    Schema.isGreaterThanOrEqualTo(0)
  ),
]);

export const windowOfFlag = (flag: string) =>
  Schema.decodeUnknownEffect(WindowFlagSchema)(flag).pipe(
    Effect.mapError(
      () =>
        new CostLimitFlagInvalid({
          message: `--window is ${costLimitWindows.join(" or ")}.`,
        })
    )
  );

export const limitOfFlag = (
  flag: string
): Effect.Effect<LimitSetting | null, CostLimitFlagInvalid> =>
  Schema.decodeUnknownEffect(LimitFlagSchema)(flag).pipe(
    Effect.map((limit) => (limit === defaultLimit ? null : limit)),
    Effect.mapError(
      () =>
        new CostLimitFlagInvalid({
          message: `--limit is a USD number of 0 or more, ${unlimited}, or ${defaultLimit}.`,
        })
    )
  );

export const setCostLimit = ({
  workerUrl,
  token,
  ownerId,
  window,
  limit,
}: Instance & {
  readonly window: CostLimitWindow;
  readonly limit: LimitSetting | null;
}) =>
  operatorPost({
    workerUrl,
    path: "/operator/cost-limits",
    token,
    body: { ownerId, window, limit },
  }).pipe(Effect.flatMap(answerOf));

export const renderCostLimits = (limits: CostLimitsResponse) =>
  limits
    .map(
      ({ window, limit, source, spentUsd, resetsAtText }) =>
        `${window}: ${limit === unlimited ? unlimited : `${limit} USD`} (${source}), spent ${spentUsd} USD, resets ${resetsAtText}`
    )
    .join("\n");

export const setDailyCostLimit = Effect.fnUntraced(function* setDailyCostLimit(
  flag: string | undefined,
  instance: Instance
) {
  if (flag === undefined) {
    return [];
  }
  return [
    renderCostLimits(
      yield* setCostLimit({
        ...instance,
        window: "daily",
        limit: yield* limitOfFlag(flag),
      })
    ),
  ];
});
