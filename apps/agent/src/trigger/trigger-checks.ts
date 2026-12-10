import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { ScriptRunner } from "../code-mode/script-runner.ts";
import type { FrozenSources } from "../code-mode/script-sources.ts";
import { Files } from "../file/files.ts";
import { Journal } from "../journal/journal.ts";
import { UsageLedger } from "../model-gateway/usage-ledger.ts";
import { leastTrusted } from "../notes/note.ts";
import { Notes } from "../notes/notes.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { localPeriodOf } from "../routine/routine-period.ts";
import { Routines } from "../routine/routines.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { Redactor } from "../tracing/redactor.ts";
import { TurnTraces } from "../tracing/turn-trace.ts";
import { recordIdsOf, runCondition } from "./condition-check.ts";
import type { ConditionResult, ConditionServices } from "./condition-check.ts";
import { encodeMatches } from "./trigger-matches.ts";
import type { TriggerMatch } from "./trigger-matches.ts";
import { Triggers } from "./triggers.ts";
import type { StoredTrigger } from "./triggers.ts";

export const conditionServicesOf = Effect.fnUntraced(
  function* conditionServicesOf(behavior: BehaviorConfig) {
    const preferences = yield* OwnerPreferences;
    return {
      stores: {
        routines: yield* Routines,
        notes: yield* Notes,
        files: yield* Files,
        journal: yield* Journal,
      },
      runner: yield* ScriptRunner,
      limits: behavior,
      timeZone: ownerTimeZone(behavior).pipe(
        Effect.provideService(OwnerPreferences, preferences),
        Effect.orDie
      ),
    } satisfies ConditionServices;
  }
);

const recordUsageOfDay = Effect.fnUntraced(function* recordUsageOfDay(
  behavior: BehaviorConfig,
  { triggerId, usageDay }: StoredTrigger
) {
  const { database } = yield* AgentStorage;
  const triggers = yield* Triggers;
  const ledger = yield* UsageLedger;
  const timeZone = Option.getOrElse(
    yield* ownerTimeZone(behavior),
    (): DateTime.TimeZone => DateTime.zoneMakeOffset(0)
  );
  const today = localPeriodOf(yield* DateTime.now, timeZone);
  if (usageDay === today) {
    return;
  }
  yield* database.transaction(() =>
    ledger
      .recordScriptRun(null, behavior.scriptRunCostUsd, "trigger_check")
      .pipe(Effect.andThen(triggers.recordUsageDay(triggerId, today)))
  );
});

interface CheckTrace {
  readonly trigger: StoredTrigger;
  readonly checkCount: number;
  readonly frozen: FrozenSources | undefined;
  readonly matches: readonly TriggerMatch[];
  readonly failureKind: string | null;
}

const recordCheckTrace = Effect.fnUntraced(function* recordCheckTrace({
  trigger,
  checkCount,
  frozen,
  matches,
  failureKind,
}: CheckTrace) {
  const traces = yield* TurnTraces;
  const redactor = yield* Redactor;
  yield* traces.record({
    eventId: `trigger-check:${trigger.triggerId}:${checkCount}`,
    task: "trigger_check",
    result:
      failureKind === null ? "trigger_check_fired" : "trigger_check_failed",
    triggerId: trigger.triggerId,
    version: trigger.version,
    script: redactor.redact(trigger.script),
    rowIds: frozen === undefined ? [] : recordIdsOf(frozen),
    inputHash: frozen?.snapshotHash ?? null,
    matches: redactor.redact(encodeMatches(matches)),
    failureKind,
  });
});

const failureKindOf = (
  result: Exclude<ConditionResult, { readonly _tag: "Matched" }>
) => {
  switch (result._tag) {
    case "Failed": {
      return result.failure.kind;
    }
    case "UnknownTrackers": {
      return "unknown_tracker";
    }
    case "TooManyRows": {
      return "too_many_rows";
    }
    default: {
      return result satisfies never;
    }
  }
};

const settleFailure = Effect.fnUntraced(function* settleFailure(
  trigger: StoredTrigger,
  failureKind: string,
  frozen: FrozenSources | undefined
) {
  const triggers = yield* Triggers;
  const checkCount = yield* triggers.recordFailedCheck(
    trigger.triggerId,
    trigger.wakeSequence,
    failureKind
  );
  yield* recordCheckTrace({
    trigger,
    checkCount,
    frozen,
    matches: [],
    failureKind,
  });
});

const checkTrigger = Effect.fnUntraced(function* checkTrigger(
  behavior: BehaviorConfig,
  trigger: StoredTrigger
) {
  const triggers = yield* Triggers;
  yield* recordUsageOfDay(behavior, trigger);
  const result = yield* runCondition(yield* conditionServicesOf(behavior), {
    script: trigger.script,
    sources: trigger.sources,
    triggerId: trigger.triggerId,
  });
  if (result._tag !== "Matched") {
    yield* settleFailure(
      trigger,
      failureKindOf(result),
      result._tag === "Failed" ? result.frozen : undefined
    );
    return;
  }
  const { frozen, matches } = result;
  const committed = yield* triggers.commitCheck({
    triggerId: trigger.triggerId,
    version: trigger.version,
    wakeSequence: trigger.wakeSequence,
    matches,
    trustLevel: leastTrusted([trigger.trustLevel, frozen.trustLevel]),
    readUntrustedFileText: frozen.readUntrustedFileText,
    recordIds: recordIdsOf(frozen),
  });
  if (Option.isSome(committed) && committed.value.fired.length > 0) {
    yield* recordCheckTrace({
      trigger,
      checkCount: committed.value.checkCount,
      frozen,
      matches: committed.value.fired,
      failureKind: null,
    });
  }
});

export const checkWokenTriggers = Effect.fnUntraced(
  function* checkWokenTriggers(behavior: BehaviorConfig) {
    const triggers = yield* Triggers;
    yield* triggers.oneCheckAtATime(
      Effect.gen(function* checkEach() {
        for (const trigger of yield* triggers.woken) {
          yield* checkTrigger(behavior, trigger).pipe(
            Effect.catchCause((cause) =>
              Effect.logError("A Trigger check did not finish", cause).pipe(
                Effect.andThen(
                  triggers.recordFailedCheck(
                    trigger.triggerId,
                    trigger.wakeSequence,
                    "check_died"
                  )
                )
              )
            )
          );
        }
      })
    );
  }
);

export const checkWokenTriggersWithoutFailing = (behavior: BehaviorConfig) =>
  checkWokenTriggers(behavior).pipe(
    Effect.catchCause((cause) =>
      Effect.logError("The Trigger checks did not run", cause)
    )
  );
