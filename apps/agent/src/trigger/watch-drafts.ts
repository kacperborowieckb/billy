import { DateTime, Duration, Effect, Option } from "effect";

import type { OwnerSummaryAccess } from "../approval/approval-summary.ts";
import { ownWordsOf } from "../background-job/job-start.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { Burst } from "../personal-agent/burst.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { sha256Hex } from "../sha256-hex.ts";
import {
  currentFireActionOf,
  frozenFireActionOf,
} from "../stored-script/fire-action.ts";
import type {
  FireActionRequest,
  FireActionServices,
} from "../stored-script/fire-action.ts";
import { instantOfLocalDueTime } from "../time/local-due-time.ts";
import { ensurePageWatchRoom, isActivePageWatch } from "./page-watch-limit.ts";
import { isPageWatchRead } from "./trigger-read.ts";
import type { TriggerRead } from "./trigger-read.ts";
import { watchesNothing } from "./trigger-sources.ts";
import type { TriggerSources } from "./trigger-sources.ts";
import { triggerDays } from "./trigger-values.ts";
import type { StoredTrigger, Triggers } from "./triggers.ts";
import { trimmedWhen } from "./trimmed-when.ts";
import {
  controlNeedsOwnerWordsMessage,
  incompleteChangeMessage,
  incompleteSetUpMessage,
  pastEndDayMessage,
  triggerNeedsOwnerWordsMessage,
  triggerNotSetUpMessage,
} from "./watch-messages.ts";
import { fireActionOf, isSameAction, tryWatch } from "./watch-tried.ts";
import { frozenPageReadOf, frozenReadOf, isSameRead } from "./watched-read.ts";
import type { ReadInput } from "./watched-read.ts";

export interface TriggerToolServices
  extends Omit<RecordedToolServices, "eventId">, FireActionServices {
  readonly triggers: Triggers["Service"];
  readonly behavior: FireActionServices["behavior"] &
    Pick<BehaviorConfig, "jobCardExpiryMillis" | "pendingApprovalExpiryMillis">;
}

export interface WatchRequest {
  readonly label?: string;
  readonly when?: string;
  readonly sources?: TriggerSources;
  readonly read?: ReadInput;
  readonly page?: PageInput;
  readonly script?: string;
  readonly endDay?: string;
  readonly act?: FireActionRequest;
}

export interface PageInput {
  readonly url: string;
}

export interface WatchTurn {
  readonly ownerWords: Option.Option<string>;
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

export const wordsOrFail = (
  ownerWords: Option.Option<string>,
  message: string
): Effect.Effect<string, ToolFailed> =>
  Option.match(ownerWords, {
    onNone: () => failed(message),
    onSome: Effect.succeed,
  });

export const ownWordsOrFail = (burst: Option.Option<Burst>, message: string) =>
  wordsOrFail(Option.flatMap(burst, ownWordsOf), message);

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

const dropStaleDrafts = Effect.fnUntraced(function* dropStaleDrafts({
  triggers,
  behavior,
}: TriggerToolServices) {
  yield* triggers.dropProposedBefore(
    DateTime.formatIso(
      DateTime.subtractDuration(
        yield* DateTime.now,
        Duration.millis(
          Math.max(
            behavior.pendingApprovalExpiryMillis,
            behavior.jobCardExpiryMillis
          )
        )
      )
    )
  );
});

const draftIdOf = (
  eventId: string,
  watchId: string,
  { label, when, sources, read, page, script, endDay, act }: WatchRequest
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
      act?.script,
      act?.tools,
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
  { ownerWords, eventId }: WatchTurn,
  request: WatchRequest
) {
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
  const goal = yield* wordsOrFail(ownerWords, triggerNeedsOwnerWordsMessage);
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
      const action =
        request.act === undefined
          ? undefined
          : yield* frozenFireActionOf(services, eventId, request.act);
      const tried = yield* tryWatch(services, {
        ...watch,
        eventId,
        approvedRead: undefined,
        access,
      });
      yield* dropStaleDrafts(services);
      const fireAction = yield* fireActionOf(services, {
        eventId,
        triggerId,
        proposalId: triggerId,
        label: watch.label,
        goal,
        action,
        tried,
      });
      yield* services.triggers.propose({
        ...watch,
        awaitsLook: tried.awaitsLook,
        dryRunMatches: tried.dryRunMatches,
        trustLevel: tried.trustLevel,
        triggerId,
        sourceEventId: eventId,
        goal,
        endsAt,
        fireAction,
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
  { ownerWords, eventId }: WatchTurn,
  {
    current,
    request,
  }: { readonly current: StoredTrigger; readonly request: WatchRequest }
) {
  const words = yield* wordsOrFail(ownerWords, controlNeedsOwnerWordsMessage);
  const proposalId = yield* draftIdOf(eventId, current.triggerId, request);
  const known = yield* services.triggers.versionOfProposal(proposalId);
  if (Option.isSome(known)) {
    return knownDraft(known.value);
  }
  const next = yield* changedPartsOf(services, eventId, { current, request });
  if (
    !differsFrom(current, next, request.endDay) &&
    request.act === undefined
  ) {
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
      const currentAction = yield* currentFireActionOf(
        services,
        current.fireAction
      );
      const action =
        request.act === undefined
          ? currentAction
          : yield* frozenFireActionOf(services, eventId, request.act);
      if (
        !differsFrom(current, next, request.endDay) &&
        isSameAction(action, currentAction)
      ) {
        return yield* new ToolFailed({ message: incompleteChangeMessage });
      }
      const tried = yield* tryWatch(services, {
        ...next,
        eventId,
        approvedRead: current.read,
        access,
      });
      yield* dropStaleDrafts(services);
      const goal = `${current.goal}\n${words}`;
      const fireAction = yield* fireActionOf(services, {
        eventId,
        triggerId: current.triggerId,
        proposalId,
        label: next.label,
        goal,
        action,
        tried,
      });
      yield* services.triggers.proposeVersion({
        ...next,
        awaitsLook: tried.awaitsLook,
        dryRunMatches: tried.dryRunMatches,
        triggerId: current.triggerId,
        proposalId,
        goal,
        endsAt,
        fireAction,
      });
      const proposed = yield* services.triggers.versionOfProposal(proposalId);
      return Option.isSome(proposed)
        ? proposed.value
        : yield* new ToolFailed({ message: triggerNotSetUpMessage });
    }, notSetUp),
  } satisfies WatchDraft;
});
