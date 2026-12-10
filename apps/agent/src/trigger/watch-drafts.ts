import { DateTime, Duration, Effect, Option } from "effect";

import { ownWordsOf } from "../background-job/job-start.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { leastTrusted } from "../notes/note.ts";
import type { Burst } from "../personal-agent/burst.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { sha256Hex } from "../sha256-hex.ts";
import { instantOfLocalDueTime } from "../time/local-due-time.ts";
import { recordIdsOf, runCondition } from "./condition-check.ts";
import type { ConditionResult, ConditionServices } from "./condition-check.ts";
import { watchesNothing } from "./trigger-sources.ts";
import type { TriggerSources } from "./trigger-sources.ts";
import { triggerDays, triggerToolName } from "./trigger-values.ts";
import type { StoredTrigger, Triggers } from "./triggers.ts";

export const triggerNeedsOwnerWordsMessage =
  "Code did not set up a watch, because no message of this request has words that the Owner wrote. Tell the Owner that you watch something only when they ask for it in their own words. Nothing is watched.";

export const controlNeedsOwnerWordsMessage =
  "Code did not change the watch, because no message of this request has words that the Owner wrote. Tell the Owner that you change a watch only when they ask for it in their own words. Nothing changed.";

export const triggerNotSetUpMessage =
  "The watch could not be set up or changed. Tell the Owner that you could not do it and that nothing changed.";

export const incompleteSetUpMessage =
  "set_up needs label, when, sources, and script, and the sources need at least one of trackerIds, notes, or fileExtracts. Call it again with all of them.";

export const incompleteChangeMessage =
  "change needs watchId and at least one of label, when, sources, script, or endDay that differs from now. Sources need at least one of trackerIds, notes, or fileExtracts.";

export const unknownWatchMessage =
  "There is no watch with this id. Call list and use a watchId from it.";

export const stoppedWatchMessage =
  "This watch is stopped and cannot start again. Set up a new watch when the Owner wants one.";

export const pastEndDayMessage =
  "endDay must be a real date as YYYY-MM-DD, today or later.";

export interface TriggerToolServices extends Omit<
  RecordedToolServices,
  "eventId"
> {
  readonly triggers: Triggers["Service"];
  readonly condition: ConditionServices;
  readonly behavior: Pick<
    BehaviorConfig,
    "pendingApprovalExpiryMillis" | "scriptRunCostUsd"
  >;
  readonly recordRunUsage: (
    eventId: string,
    costUsd: number
  ) => Effect.Effect<void>;
  readonly recordRunReads: (
    recordIds: readonly string[],
    eventId: string
  ) => Effect.Effect<void>;
}

export interface WatchRequest {
  readonly label?: string;
  readonly when?: string;
  readonly sources?: TriggerSources;
  readonly script?: string;
  readonly endDay?: string;
}

export interface WatchTurn {
  readonly burst: Option.Option<Burst>;
  readonly eventId: string;
}

export const ownWordsOrFail = (
  burst: Option.Option<Burst>,
  message: string
): Effect.Effect<string, ToolFailed> =>
  Option.match(Option.flatMap(burst, ownWordsOf), {
    onNone: () => Effect.fail(new ToolFailed({ message })),
    onSome: Effect.succeed,
  });

const trimmedWhen = (when: string) => when.trim().replace(/[.?!]+$/u, "");

const defaultEnd = DateTime.now.pipe(
  Effect.map((now) =>
    DateTime.formatIso(DateTime.add(now, { days: triggerDays }))
  )
);

const endOfDay = Effect.fnUntraced(function* endOfDay(
  { condition }: TriggerToolServices,
  endDay: string
) {
  const zone = Option.getOrElse(
    yield* condition.timeZone,
    (): DateTime.TimeZone => DateTime.zoneMakeOffset(0)
  );
  const now = yield* DateTime.now;
  const end = instantOfLocalDueTime(`${endDay}T23:59`, zone).pipe(
    Option.filter((instant) => DateTime.isGreaterThan(instant, now))
  );
  return Option.isNone(end)
    ? yield* new ToolFailed({ message: pastEndDayMessage })
    : DateTime.formatIso(end.value);
});

const dryRunFailureOf = (
  result: Exclude<ConditionResult, { readonly _tag: "Matched" }>
) => {
  switch (result._tag) {
    case "UnknownTrackers": {
      return `No Tracker has the id ${result.trackerIds.join(", ")}. Use the Tracker ids of the Owner Context Block.`;
    }
    case "TooManyRows": {
      return `The sources hold ${result.rows} rows, and a check may read at most ${result.limit}. Declare fewer sources.`;
    }
    case "Failed": {
      const { kind, message } = result.failure;
      return result.frozen.trustLevel === "owner"
        ? `The check failed with ${kind}: ${message}`
        : `The check failed with ${kind}.`;
    }
    default: {
      return result satisfies never;
    }
  }
};

const dryRun = Effect.fnUntraced(function* dryRun(
  { condition, behavior, recordRunUsage, recordRunReads }: TriggerToolServices,
  eventId: string,
  watch: { readonly script: string; readonly sources: TriggerSources }
) {
  yield* recordRunUsage(eventId, behavior.scriptRunCostUsd);
  const result = yield* runCondition(condition, watch);
  if (result._tag !== "Matched") {
    return yield* new ToolFailed({
      message: `Nothing changed. ${dryRunFailureOf(result)} Fix it and call ${triggerToolName} again.`,
    });
  }
  const recordIds = recordIdsOf(result.frozen);
  yield* recordRunReads(recordIds, eventId);
  yield* condition.stores.files.recordTextReadsOfRecords(recordIds, eventId);
  return result;
});

const dropStaleDrafts = Effect.fnUntraced(function* dropStaleDrafts({
  triggers,
  behavior,
}: TriggerToolServices) {
  yield* triggers.dropProposedBefore(
    DateTime.formatIso(
      DateTime.subtractDuration(
        yield* DateTime.now,
        Duration.millis(behavior.pendingApprovalExpiryMillis)
      )
    )
  );
});

const draftIdOf = (
  eventId: string,
  watchId: string,
  { label, when, sources, script, endDay }: WatchRequest
) =>
  sha256Hex(
    JSON.stringify([
      eventId,
      watchId,
      label,
      when,
      sources?.trackerIds,
      sources?.notes,
      sources?.fileExtracts,
      script,
      endDay,
    ])
  ).pipe(Effect.map((hash) => hash.slice(0, 32)));

export const draftSetUp = Effect.fnUntraced(function* draftSetUp(
  services: TriggerToolServices,
  { burst, eventId }: WatchTurn,
  request: WatchRequest
) {
  const goal = yield* ownWordsOrFail(burst, triggerNeedsOwnerWordsMessage);
  const { label, when, sources, script, endDay } = request;
  if (
    label === undefined ||
    when === undefined ||
    sources === undefined ||
    script === undefined ||
    watchesNothing(sources)
  ) {
    return yield* new ToolFailed({ message: incompleteSetUpMessage });
  }
  const triggerId = `watch-${yield* draftIdOf(eventId, "", request)}`;
  const known = yield* services.triggers.byId(triggerId);
  if (Option.isSome(known)) {
    return known.value;
  }
  const endsAt =
    endDay === undefined
      ? yield* defaultEnd
      : yield* endOfDay(services, endDay);
  const result = yield* dryRun(services, eventId, { script, sources });
  yield* dropStaleDrafts(services);
  yield* services.triggers.propose({
    triggerId,
    sourceEventId: eventId,
    trustLevel: result.frozen.trustLevel,
    label: label.trim(),
    whenLine: trimmedWhen(when),
    goal,
    script,
    sources,
    dryRunMatches: result.matches,
    endsAt,
  });
  const proposed = yield* services.triggers.byId(triggerId);
  return Option.isSome(proposed)
    ? proposed.value
    : yield* new ToolFailed({ message: triggerNotSetUpMessage });
});

const keptEnd = (current: StoredTrigger) =>
  DateTime.now.pipe(
    Effect.flatMap((now) =>
      current.state !== "ended" && current.endsAt > DateTime.formatIso(now)
        ? Effect.succeed(current.endsAt)
        : defaultEnd
    )
  );

const differsFrom = (
  current: StoredTrigger,
  next: Pick<StoredTrigger, "label" | "whenLine" | "script" | "sources">,
  endDay: string | undefined
) =>
  endDay !== undefined ||
  next.label !== current.label ||
  next.whenLine !== current.whenLine ||
  next.script !== current.script ||
  JSON.stringify(next.sources) !== JSON.stringify(current.sources);

export const draftChange = Effect.fnUntraced(function* draftChange(
  services: TriggerToolServices,
  { burst, eventId }: WatchTurn,
  {
    current,
    request,
  }: { readonly current: StoredTrigger; readonly request: WatchRequest }
) {
  const words = yield* ownWordsOrFail(burst, controlNeedsOwnerWordsMessage);
  const proposalId = yield* draftIdOf(eventId, current.triggerId, request);
  const known = yield* services.triggers.versionOfProposal(proposalId);
  if (Option.isSome(known)) {
    return known.value;
  }
  const next = {
    label: request.label?.trim() ?? current.label,
    whenLine:
      request.when === undefined ? current.whenLine : trimmedWhen(request.when),
    script: request.script ?? current.script,
    sources: request.sources ?? current.sources,
  };
  if (
    watchesNothing(next.sources) ||
    !differsFrom(current, next, request.endDay)
  ) {
    return yield* new ToolFailed({ message: incompleteChangeMessage });
  }
  const endsAt =
    request.endDay === undefined
      ? yield* keptEnd(current)
      : yield* endOfDay(services, request.endDay);
  const result = yield* dryRun(services, eventId, next);
  yield* dropStaleDrafts(services);
  yield* services.triggers.proposeVersion({
    ...next,
    triggerId: current.triggerId,
    proposalId,
    goal: `${current.goal}\n${words}`,
    dryRunMatches: result.matches,
    endsAt,
  });
  const proposed = yield* services.triggers.versionOfProposal(proposalId);
  if (Option.isNone(proposed)) {
    return yield* new ToolFailed({ message: triggerNotSetUpMessage });
  }
  return {
    ...proposed.value,
    trustLevel: leastTrusted([current.trustLevel, result.frozen.trustLevel]),
  };
});
