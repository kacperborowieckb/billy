import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { ScriptRunner } from "../code-mode/script-runner.ts";
import type { FrozenSources } from "../code-mode/script-sources.ts";
import { Files } from "../file/files.ts";
import { Journal } from "../journal/journal.ts";
import { journalMcpCall } from "../mcp/mcp-call-journal.ts";
import { mcpEntryOf } from "../mcp/mcp-catalog.ts";
import { McpConnections } from "../mcp/mcp-connections.ts";
import { McpHubPort } from "../mcp/mcp-hub-contract.ts";
import { fingerprintedMcpCopiesOf } from "../mcp/mcp-tool-fingerprint.ts";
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
import type {
  ConditionInput,
  ConditionResult,
  ConditionServices,
} from "./condition-check.ts";
import { pauseReasonOf } from "./trigger-failure.ts";
import type { CheckFailureKind } from "./trigger-failure.ts";
import { encodeMatches } from "./trigger-matches.ts";
import type { TriggerMatch } from "./trigger-matches.ts";
import { runTriggerRead } from "./trigger-read.ts";
import type { TriggerRead } from "./trigger-read.ts";
import { triggerCheckEventPrefix } from "./trigger-values.ts";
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
      .recordToolCost({
        task: "trigger_check",
        eventId: null,
        costUsd: behavior.scriptRunCostUsd,
      })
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
    eventId: `${triggerCheckEventPrefix}${trigger.triggerId}:${checkCount}`,
    task: "trigger_check",
    result:
      failureKind === null ? "trigger_check_fired" : "trigger_check_failed",
    triggerId: trigger.triggerId,
    version: trigger.version,
    script: redactor.redact(trigger.script),
    ...(trigger.read === undefined
      ? {}
      : { read: `${trigger.read.connection} ${trigger.read.tool}` }),
    rowIds: frozen === undefined ? [] : recordIdsOf(frozen),
    inputHash: frozen?.snapshotHash ?? null,
    matches: redactor.redact(encodeMatches(matches)),
    failureKind,
  });
});

const failureKindOf = (
  result: Exclude<ConditionResult, { readonly _tag: "Matched" }>
): CheckFailureKind => {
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
  failureKind: CheckFailureKind,
  frozen: FrozenSources | undefined
) {
  const { database } = yield* AgentStorage;
  const triggers = yield* Triggers;
  yield* database.transaction(() =>
    Effect.gen(function* settleFailureEffect() {
      const checkCount = yield* triggers.recordFailedCheck(
        trigger,
        failureKind
      );
      if (Option.isSome(checkCount)) {
        const reason = pauseReasonOf(failureKind);
        yield* reason === undefined
          ? triggers.settleTemporaryFailure(trigger, checkCount.value)
          : triggers.settlePermanentFailure(trigger, reason, checkCount.value);
        yield* recordCheckTrace({
          trigger,
          checkCount: checkCount.value,
          frozen,
          matches: [],
          failureKind,
        });
      }
    })
  );
});

const checkInput = Effect.fnUntraced(function* checkInput(
  behavior: BehaviorConfig,
  trigger: StoredTrigger,
  input: ConditionInput
) {
  const triggers = yield* Triggers;
  const result = yield* runCondition(yield* conditionServicesOf(behavior), {
    script: trigger.script,
    input,
    stored: trigger,
  });
  if (result._tag !== "Matched") {
    yield* settleFailure(
      trigger,
      failureKindOf(result),
      result._tag === "Failed" ? result.frozen : undefined
    );
    return "failed" as const;
  }
  const { frozen, matches } = result;
  const { database } = yield* AgentStorage;
  return yield* database.transaction(() =>
    Effect.gen(function* commitCheckedEffect() {
      const committed = yield* triggers.commitCheck({
        triggerId: trigger.triggerId,
        version: trigger.version,
        wakeSequence: trigger.wakeSequence,
        forgetCount: trigger.forgetCount,
        matches,
        trustLevel: leastTrusted([trigger.trustLevel, frozen.trustLevel]),
        readUntrustedFileText: frozen.readUntrustedFileText,
        recordIds: recordIdsOf(frozen),
      });
      if (Option.isNone(committed) || committed.value.fired.length === 0) {
        return "unchanged" as const;
      }
      yield* recordCheckTrace({
        trigger,
        checkCount: committed.value.checkCount,
        frozen,
        matches: committed.value.fired,
        failureKind: null,
      });
      return "fired" as const;
    })
  );
});

const checkRecords = Effect.fnUntraced(function* checkRecords(
  behavior: BehaviorConfig,
  trigger: StoredTrigger
) {
  yield* recordUsageOfDay(behavior, trigger);
  const checked = yield* checkInput(behavior, trigger, {
    _tag: "Records",
    sources: trigger.sources,
  });
  if (checked !== "failed") {
    yield* (yield* Triggers).clearRecordRetry(trigger.triggerId);
  }
});

const serviceReadServicesOf = Effect.fnUntraced(function* serviceReadServicesOf(
  behavior: BehaviorConfig,
  { connection }: TriggerRead
) {
  const connections = yield* McpConnections;
  const tools = yield* connections.tools(connection);
  const state = yield* connections.stateOf(connection);
  return {
    catalog: connections.catalog,
    copies: new Map([
      [
        connection,
        yield* Effect.promise(() => fingerprintedMcpCopiesOf(tools)),
      ],
    ]),
    states: new Map(state === undefined ? [] : [[connection, state]]),
    signIns: yield* connections.signIns,
    hub: yield* McpHubPort,
    behavior,
  };
});

const unlistedRetrySeconds = 3600;

const scheduleAfterRhythm = Effect.fnUntraced(function* scheduleAfterRhythm(
  { triggerId }: StoredTrigger,
  { connection }: TriggerRead
) {
  const triggers = yield* Triggers;
  const { catalog } = yield* McpConnections;
  const seconds =
    mcpEntryOf(catalog, connection)?.pollSeconds ?? unlistedRetrySeconds;
  yield* triggers.scheduleNextPoll(
    triggerId,
    DateTime.add(yield* DateTime.now, { seconds })
  );
});

const readAndCheck = Effect.fnUntraced(function* readAndCheck(
  behavior: BehaviorConfig,
  trigger: StoredTrigger,
  read: TriggerRead
) {
  const outcome = yield* runTriggerRead(
    yield* serviceReadServicesOf(behavior, read),
    read
  );
  if (outcome._tag === "Unread") {
    yield* settleFailure(trigger, outcome.failureKind, undefined);
    return { checked: "failed" as const, status: outcome.status };
  }
  const checked = yield* checkInput(behavior, trigger, {
    _tag: "Service",
    readResult: outcome.result,
  });
  return { checked, status: outcome.status };
});

const checkService = Effect.fnUntraced(function* checkService(
  behavior: BehaviorConfig,
  trigger: StoredTrigger,
  read: TriggerRead
) {
  yield* scheduleAfterRhythm(trigger, read);
  yield* recordUsageOfDay(behavior, trigger);
  const { checked, status } = yield* readAndCheck(behavior, trigger, read);
  if (checked !== "unchanged" && status !== undefined) {
    yield* journalMcpCall(yield* Journal, {
      _tag: "McpToolCalled",
      eventId: `${triggerCheckEventPrefix}${trigger.triggerId}`,
      catalogId: read.connection,
      tool: read.tool,
      callClass: "Read",
      status,
    });
  }
});

const checkCurrent = Effect.fnUntraced(function* checkCurrent(
  behavior: BehaviorConfig,
  trigger: StoredTrigger
) {
  if (!(yield* (yield* Triggers).isStillCurrent(trigger))) {
    return;
  }
  yield* trigger.read === undefined
    ? checkRecords(behavior, trigger)
    : checkService(behavior, trigger, trigger.read);
});

const checkSafely = (behavior: BehaviorConfig, trigger: StoredTrigger) =>
  checkCurrent(behavior, trigger).pipe(
    Effect.catchCause((cause) =>
      Effect.logError("A Trigger check did not finish", cause).pipe(
        Effect.andThen(settleFailure(trigger, "check_died", undefined))
      )
    )
  );

export const checkWokenTriggers = Effect.fnUntraced(
  function* checkWokenTriggers(behavior: BehaviorConfig) {
    const triggers = yield* Triggers;
    yield* triggers.oneCheckAtATime(
      Effect.gen(function* checkEach() {
        for (const trigger of yield* triggers.woken) {
          yield* checkSafely(behavior, trigger);
        }
      })
    );
  }
);

const checkDuePolls = Effect.fnUntraced(function* checkDuePolls(
  behavior: BehaviorConfig
) {
  const triggers = yield* Triggers;
  yield* triggers.onePollAtATime(
    Effect.gen(function* pollEach() {
      for (const trigger of yield* triggers.duePolls) {
        const check = checkSafely(behavior, trigger);
        yield* trigger.read === undefined
          ? triggers.oneCheckAtATime(check)
          : check;
      }
    })
  );
});

const withoutFailing = <A, E, R>(checks: Effect.Effect<A, E, R>) =>
  checks.pipe(
    Effect.catchCause((cause) =>
      Effect.logError("The Trigger checks did not run", cause)
    )
  );

export const checkDuePollsWithoutFailing = (behavior: BehaviorConfig) =>
  withoutFailing(checkDuePolls(behavior));

export const checkWokenTriggersWithoutFailing = (behavior: BehaviorConfig) =>
  withoutFailing(checkWokenTriggers(behavior));
