import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { GoalHelp } from "../quiet-look/goal-help.ts";
import { Triggers } from "../trigger/triggers.ts";
import type { StoredTrigger } from "../trigger/triggers.ts";

export type SuggestionExpiry = Pick<
  BehaviorConfig,
  "pendingApprovalExpiryMillis"
>;

export const isSuggestionExpired = (
  { toldAt }: Pick<GoalHelp, "toldAt">,
  { pendingApprovalExpiryMillis }: SuggestionExpiry,
  now: DateTime.Utc
) =>
  toldAt !== undefined &&
  DateTime.isLessThanOrEqualTo(
    DateTime.add(DateTime.makeUnsafe(toldAt), {
      milliseconds: pendingApprovalExpiryMillis,
    }),
    now
  );

export const proposedTriggerOf = Effect.fnUntraced(function* proposedTriggerOf({
  triggerId,
}: Pick<GoalHelp, "triggerId">) {
  if (triggerId === undefined) {
    return Option.none<StoredTrigger>();
  }
  return Option.filter(
    yield* (yield* Triggers).byId(triggerId),
    ({ state }) => state === "proposed"
  );
});
