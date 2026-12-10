import { DateTime, Duration, Effect, Option } from "effect";

import type { OwnerSummaryAccess } from "../approval/approval-summary.ts";
import { ownWordsOf } from "../background-job/job-start.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { Burst } from "../personal-agent/burst.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { sha256Hex } from "../sha256-hex.ts";
import { instantOfLocalDueTime } from "../time/local-due-time.ts";
import { ensurePageWatchRoom, isActivePageWatch } from "./page-watch-limit.ts";
import { dryRunFailureOf, dryRunOf } from "./trigger-dry-run.ts";
import type { DryRunServices } from "./trigger-dry-run.ts";
import { isPageWatchRead } from "./trigger-read.ts";
import type { TriggerRead } from "./trigger-read.ts";
import { watchesNothing } from "./trigger-sources.ts";
import type { TriggerSources } from "./trigger-sources.ts";
import { triggerDays, triggerToolName } from "./trigger-values.ts";
import type { StoredTrigger, Triggers } from "./triggers.ts";
import {
  frozenPageReadOf,
  frozenReadOf,
  isSameRead,
  mayReadNow,
} from "./watched-read.ts";
import type { ReadInput } from "./watched-read.ts";

export const triggerNeedsOwnerWordsMessage =
  "Code did not set up a watch, because no message of this request has words that the Owner wrote. Tell the Owner that you watch something only when they ask for it in their own words. Nothing is watched.";

export const controlNeedsOwnerWordsMessage =
  "Code did not change the watch, because no message of this request has words that the Owner wrote. Tell the Owner that you change a watch only when they ask for it in their own words. Nothing changed.";

export const triggerNotSetUpMessage =
  "The watch could not be set up or changed. Tell the Owner that you could not do it and that nothing changed.";

export const incompleteSetUpMessage =
  "set_up needs label, when, script, and exactly one of sources, read, or page. The sources need at least one of trackerIds, notes, or fileExtracts. Call it again with all of them.";

export const incompleteChangeMessage =
  "change needs watchId and at least one of label, when, sources, read, page, script, or endDay that differs from now. Give only one of sources, read, or page. Sources need at least one of trackerIds, notes, or fileExtracts.";

export const unknownWatchMessage =
  "There is no watch with this id. Call list and use a watchId from it.";

export const stoppedWatchMessage =
  "This watch is stopped and cannot start again. Set up a new watch when the Owner wants one.";

export const pastEndDayMessage =
  "endDay must be a real date as YYYY-MM-DD, today or later.";

export interface TriggerToolServices
  extends Omit<RecordedToolServices, "eventId">, DryRunServices {
  readonly triggers: Triggers["Service"];
  readonly behavior: DryRunServices["behavior"] &
    Pick<BehaviorConfig, "pendingApprovalExpiryMillis">;
}

export interface WatchRequest {
  readonly label?: string;
  readonly when?: string;
  readonly sources?: TriggerSources;
  readonly read?: ReadInput;
  readonly page?: PageInput;
  readonly script?: string;
  readonly endDay?: string;
}

export interface PageInput {
  readonly url: string;
}

export interface WatchTurn {
  readonly burst: Option.Option<Burst>;
  readonly eventId: string;
}

export interface WatchDraft {
  readonly label: string;
  readonly whenLine: string;
  readonly drafted: (
    access: OwnerSummaryAccess | undefined
  ) => Effect.Effect<StoredTrigger, ToolFailed>;
}

const failed = (message: string) => Effect.fail(new ToolFailed({ message }));

const notSetUp = Effect.mapError((failure: unknown) =>
  failure instanceof ToolFailed
    ? failure
    : new ToolFailed({ message: triggerNotSetUpMessage })
);

export const ownWordsOrFail = (
  burst: Option.Option<Burst>,
  message: string
): Effect.Effect<string, ToolFailed> =>
  Option.match(Option.flatMap(burst, ownWordsOf), {
    onNone: () => failed(message),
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

interface TriedWatch {
  readonly eventId: string;
  readonly script: string;
  readonly sources: TriggerSources;
  readonly read: TriggerRead | undefined;
  readonly approvedRead: TriggerRead | undefined;
  readonly access: OwnerSummaryAccess | undefined;
}

const tryWatch = Effect.fnUntraced(function* tryWatch(
  services: TriggerToolServices,
  { eventId, script, sources, read, approvedRead, access }: TriedWatch
) {
  if (access === undefined) {
    return yield* new ToolFailed({ message: triggerNotSetUpMessage });
  }
  if (
    read !== undefined &&
    !mayReadNow(services.mcp, { read, approved: approvedRead, access })
  ) {
    return {
      awaitsLook: true,
      dryRunMatches: [],
      trustLevel: access.trustLevel,
    };
  }
  const result = yield* dryRunOf(services, { eventId, script, sources, read });
  if (result._tag !== "Matched") {
    return yield* new ToolFailed({
      message: `Nothing changed. ${dryRunFailureOf(result)} Fix it and call ${triggerToolName} again.`,
    });
  }
  return {
    awaitsLook: false,
    dryRunMatches: result.matches,
    trustLevel: result.frozen.trustLevel,
  };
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
  { label, when, sources, read, page, script, endDay }: WatchRequest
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
      read?.connection,
      read?.tool,
      read?.arguments,
      page?.url,
      script,
      endDay,
    ])
  ).pipe(Effect.map((hash) => hash.slice(0, 32)));

const knownDraft = (trigger: StoredTrigger): WatchDraft => ({
  label: trigger.label,
  whenLine: trigger.whenLine,
  drafted: () => Effect.succeed(trigger),
});

const watchesOneKind = ({ sources, read, page }: WatchRequest) =>
  [
    sources !== undefined && !watchesNothing(sources),
    read !== undefined,
    page !== undefined,
  ].filter(Boolean).length === 1;

const requestedReadOf = Effect.fnUntraced(function* requestedReadOf(
  services: TriggerToolServices,
  eventId: string,
  { read, page }: Pick<WatchRequest, "read" | "page">
) {
  if (page !== undefined) {
    return yield* frozenPageReadOf(page.url);
  }
  return read === undefined
    ? undefined
    : yield* frozenReadOf(services.mcp, eventId, read);
});

const readsAPage = (read: TriggerRead | undefined) =>
  read !== undefined && isPageWatchRead(read);

export const planSetUp = Effect.fnUntraced(function* planSetUp(
  services: TriggerToolServices,
  { burst, eventId }: WatchTurn,
  request: WatchRequest
) {
  const goal = yield* ownWordsOrFail(burst, triggerNeedsOwnerWordsMessage);
  const { label, when, script, endDay } = request;
  if (
    label === undefined ||
    when === undefined ||
    script === undefined ||
    !watchesOneKind(request)
  ) {
    return yield* new ToolFailed({ message: incompleteSetUpMessage });
  }
  const triggerId = `watch-${yield* draftIdOf(eventId, "", request)}`;
  const known = yield* services.triggers.byId(triggerId);
  if (Option.isSome(known)) {
    return knownDraft(known.value);
  }
  const endsAt =
    endDay === undefined
      ? yield* defaultEnd
      : yield* endOfDay(services, endDay);
  const read = yield* requestedReadOf(services, eventId, request);
  if (readsAPage(read)) {
    yield* ensurePageWatchRoom(services.triggers, undefined);
  }
  const watch = {
    label: label.trim(),
    whenLine: trimmedWhen(when),
    script,
    sources: read === undefined ? (request.sources ?? {}) : {},
    read,
  };
  return {
    label: watch.label,
    whenLine: watch.whenLine,
    drafted: Effect.fnUntraced(function* draftSetUp(access) {
      const tried = yield* tryWatch(services, {
        ...watch,
        eventId,
        approvedRead: undefined,
        access,
      });
      yield* dropStaleDrafts(services);
      yield* services.triggers.propose({
        ...watch,
        ...tried,
        triggerId,
        sourceEventId: eventId,
        goal,
        endsAt,
      });
      const proposed = yield* services.triggers.byId(triggerId);
      return Option.isSome(proposed)
        ? proposed.value
        : yield* new ToolFailed({ message: triggerNotSetUpMessage });
    }, notSetUp),
  } satisfies WatchDraft;
});

const keptEnd = (current: StoredTrigger) =>
  DateTime.now.pipe(
    Effect.flatMap((now) =>
      current.state !== "ended" && current.endsAt > DateTime.formatIso(now)
        ? Effect.succeed(current.endsAt)
        : defaultEnd
    )
  );

type ChangedParts = Pick<
  StoredTrigger,
  "label" | "whenLine" | "script" | "sources" | "read"
>;

const differsFrom = (
  current: StoredTrigger,
  next: ChangedParts,
  endDay: string | undefined
) =>
  endDay !== undefined ||
  next.label !== current.label ||
  next.whenLine !== current.whenLine ||
  next.script !== current.script ||
  !isSameRead(next.read, current.read) ||
  JSON.stringify(next.sources) !== JSON.stringify(current.sources);

const changedPartsOf = Effect.fnUntraced(function* changedPartsOf(
  services: TriggerToolServices,
  eventId: string,
  {
    current,
    request,
  }: { readonly current: StoredTrigger; readonly request: WatchRequest }
) {
  const parts = {
    label: request.label?.trim() ?? current.label,
    whenLine:
      request.when === undefined ? current.whenLine : trimmedWhen(request.when),
    script: request.script ?? current.script,
  };
  if (request.read !== undefined || request.page !== undefined) {
    return watchesOneKind(request)
      ? {
          ...parts,
          sources: {},
          read: yield* requestedReadOf(services, eventId, request),
        }
      : yield* new ToolFailed({ message: incompleteChangeMessage });
  }
  if (request.sources !== undefined) {
    return watchesNothing(request.sources)
      ? yield* new ToolFailed({ message: incompleteChangeMessage })
      : { ...parts, sources: request.sources, read: undefined };
  }
  return {
    ...parts,
    sources: current.sources,
    read:
      current.read === undefined || isPageWatchRead(current.read)
        ? current.read
        : yield* frozenReadOf(services.mcp, eventId, current.read),
  };
});

export const planChange = Effect.fnUntraced(function* planChange(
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
    return knownDraft(known.value);
  }
  const next = yield* changedPartsOf(services, eventId, { current, request });
  if (!differsFrom(current, next, request.endDay)) {
    return yield* new ToolFailed({ message: incompleteChangeMessage });
  }
  if (readsAPage(next.read) && !isActivePageWatch(current)) {
    yield* ensurePageWatchRoom(services.triggers, current.triggerId);
  }
  const endsAt =
    request.endDay === undefined
      ? yield* keptEnd(current)
      : yield* endOfDay(services, request.endDay);
  return {
    label: next.label,
    whenLine: next.whenLine,
    drafted: Effect.fnUntraced(function* draftChange(access) {
      const { awaitsLook, dryRunMatches } = yield* tryWatch(services, {
        ...next,
        eventId,
        approvedRead: current.read,
        access,
      });
      yield* dropStaleDrafts(services);
      yield* services.triggers.proposeVersion({
        ...next,
        awaitsLook,
        dryRunMatches,
        triggerId: current.triggerId,
        proposalId,
        goal: `${current.goal}\n${words}`,
        endsAt,
      });
      const proposed = yield* services.triggers.versionOfProposal(proposalId);
      return Option.isSome(proposed)
        ? proposed.value
        : yield* new ToolFailed({ message: triggerNotSetUpMessage });
    }, notSetUp),
  } satisfies WatchDraft;
});
