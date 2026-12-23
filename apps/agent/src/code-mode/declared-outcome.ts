import { Effect } from "effect";

import { ScriptFailed } from "./script-failure.ts";
import type { ScriptOutcome } from "./script-runner.ts";
import type { FrozenSources } from "./script-sources.ts";

const undeclaredTrackerIdsOf = (
  outcome: ScriptOutcome,
  frozen: FrozenSources
) =>
  "noData" in outcome
    ? outcome.noData.trackerIds.filter(
        (trackerId) => !frozen.rowIds.trackers.includes(trackerId)
      )
    : [];

const intentCountOf = (outcome: ScriptOutcome) =>
  "values" in outcome ? (outcome.intents?.length ?? 0) : 0;

const invalidOutcome = (message: string) =>
  Effect.fail(new ScriptFailed({ kind: "invalid_outcome", message }));

export const declaredOutcomeOf =
  (frozen: FrozenSources, maxIntents: number) =>
  (outcome: ScriptOutcome): Effect.Effect<ScriptOutcome, ScriptFailed> => {
    const undeclared = undeclaredTrackerIdsOf(outcome, frozen);
    if (undeclared.length > 0) {
      return invalidOutcome(
        `noData names ${undeclared.join(", ")}, which the sources do not declare.`
      );
    }
    const intents = intentCountOf(outcome);
    return intents > maxIntents
      ? invalidOutcome(
          `The run returned ${intents} Intents, and one run may return at most ${maxIntents}.`
        )
      : Effect.succeed(outcome);
  };
