import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { FrozenSources } from "../code-mode/script-sources.ts";
import { UsageLedger } from "../model-gateway/usage-ledger.ts";
import { pageHostOf } from "../page-read/page-url.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { localPeriodOf } from "../routine/routine-period.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { Redactor } from "../tracing/redactor.ts";
import { TurnTraces } from "../tracing/turn-trace.ts";
import { recordIdsOf } from "./condition-check.ts";
import { encodeMatches } from "./trigger-matches.ts";
import type { TriggerMatch } from "./trigger-matches.ts";
import { isPageWatchRead } from "./trigger-read.ts";
import type { TriggerRead } from "./trigger-read.ts";
import {
  triggerCheckEventPrefix,
  triggerUsageEventPrefix,
} from "./trigger-values.ts";
import { Triggers } from "./triggers.ts";
import type { StoredTrigger } from "./triggers.ts";

export const recordUsageOfDay = Effect.fnUntraced(function* recordUsageOfDay(
  behavior: BehaviorConfig,
  { triggerId, usageDay }: StoredTrigger,
  browserCostUsd = 0
) {
  const { database } = yield* AgentStorage;
  const triggers = yield* Triggers;
  const ledger = yield* UsageLedger;
  const timeZone = Option.getOrElse(
    yield* ownerTimeZone(behavior),
    (): DateTime.TimeZone => DateTime.zoneMakeOffset(0)
  );
  const today = localPeriodOf(yield* DateTime.now, timeZone);
  const eventId = `${triggerUsageEventPrefix}${triggerId}:${today}`;
  if (usageDay === today) {
    if (browserCostUsd > 0) {
      yield* ledger.addToolCost({
        task: "trigger_check",
        eventId,
        costUsd: browserCostUsd,
      });
    }
    return;
  }
  yield* database.transaction(() =>
    ledger
      .addToolCost({
        task: "trigger_check",
        eventId,
        costUsd: behavior.scriptRunCostUsd + browserCostUsd,
      })
      .pipe(Effect.andThen(triggers.recordUsageDay(triggerId, today)))
  );
});

const tracedReadOf = (read: TriggerRead) =>
  isPageWatchRead(read)
    ? `page ${pageHostOf(read.url)}`
    : `${read.connection} ${read.tool}`;

interface CheckTrace {
  readonly trigger: StoredTrigger;
  readonly checkCount: number;
  readonly frozen: FrozenSources | undefined;
  readonly matches: readonly TriggerMatch[];
  readonly failureKind: string | null;
}

export const recordCheckTrace = Effect.fnUntraced(function* recordCheckTrace({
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
    ...(trigger.read === undefined ? {} : { read: tracedReadOf(trigger.read) }),
    rowIds: frozen === undefined ? [] : recordIdsOf(frozen),
    inputHash: frozen?.snapshotHash ?? null,
    matches: redactor.redact(encodeMatches(matches)),
    failureKind,
  });
});
