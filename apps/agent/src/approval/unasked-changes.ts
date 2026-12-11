import { Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type {
  CallReview,
  ReviewedCall,
} from "../model-gateway/tool-approval.ts";
import { Redactor } from "../tracing/redactor.ts";
import { holdsOperatorSecret } from "./draft-approval.ts";
import { outsideChangesOf } from "./outside-changes.ts";
import { operatorSecretChangeReason } from "./tool-gate.ts";
import type { ValueSource } from "./value-source.ts";

export type UnaskedChangeReview = Pick<
  CallReview,
  "changeLimitReached" | "admitUndoableChange" | "outsideChanges"
>;

export const unaskedChangesOf = Effect.fnUntraced(function* unaskedChangesOf(
  runKey: string,
  { maxUnaskedChangesPerRun }: Pick<BehaviorConfig, "maxUnaskedChangesPerRun">
) {
  const redactor = yield* Redactor;
  const outside = yield* outsideChangesOf(runKey);

  const admitUndoableChange = Effect.fnUntraced(function* admitUndoableChange(
    call: ReviewedCall,
    source: ValueSource
  ) {
    if (holdsOperatorSecret(redactor, call.input)) {
      return Option.some(operatorSecretChangeReason);
    }
    if (source === "Outside") {
      yield* outside.admit(call.toolCallId);
    }
    return Option.none<string>();
  });

  const review: UnaskedChangeReview = {
    changeLimitReached: Effect.sync(
      () => outside.count() >= maxUnaskedChangesPerRun
    ),
    admitUndoableChange,
    outsideChanges: Effect.sync(outside.ids),
  };
  return { admit: outside.admit, review };
});
