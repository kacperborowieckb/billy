import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { WindowStatus } from "../cost-limit/cost-limit-status.ts";
import { costLimitReachedText } from "../cost-limit/cost-limit-text.ts";
import {
  catalogIdsLookedAt,
  endFirstLook,
} from "../first-look/end-first-look.ts";
import { withUnreadServicesTold } from "../first-look/first-look-reads.ts";
import type { LookedAtService } from "../first-look/first-look-reads.ts";
import {
  firstLookInstructions,
  firstLookSection,
} from "../first-look/first-look-section.ts";
import {
  firstLookSession,
  rememberCodeText,
} from "../first-look/first-look-session.ts";
import {
  firstLookCostLimitText,
  firstLookFailureText,
  firstLookRequest,
} from "../first-look/first-look-text.ts";
import { maxFirstLookOffers } from "../first-look/first-look-values.ts";
import type { FirstLookOutcome } from "../first-look/first-look-values.ts";
import { mcpEntryOf } from "../mcp/mcp-catalog.ts";
import { McpConnections } from "../mcp/mcp-connections.ts";
import type { OwnerId } from "../owner-id.ts";
import type { FirstLookAction } from "../schedule/schedule-action.ts";
import type { Schedule } from "../schedule/schedule.ts";
import { Schedules } from "../schedule/schedules.ts";
import {
  deliveryStateOf,
  fail,
  recordFailure,
  send,
  sendFailureNotice,
} from "./delivery.ts";
import type { DeliveryState } from "./delivery.ts";
import { Inbox } from "./inbox.ts";
import type { ScheduleFiredEvent } from "./inbox.ts";
import { runModelTurn } from "./model-turn.ts";
import {
  reachedCostLimit,
  recordCostLimitReached,
} from "./owner-cost-limit-gate.ts";
import { sendFailureOf } from "./turn-failure.ts";
import { unpreparedTurn } from "./turn-preparation.ts";
import { TurnProgress } from "./turn-progress.ts";
import { scheduledTaskTraceOf } from "./turn-record.ts";
import { settleFromJournal } from "./turn-recovery.ts";
import type { Restart } from "./turn-restart.ts";
import type { SideSession } from "./turn-session.ts";
import { sendVoiceCardWhenDue } from "./voice-card-send.ts";
import { writeBackMarkerOf } from "./write-back.ts";
import type { WriteBackMarker } from "./write-back.ts";

type FirstLookSchedule = Schedule & { readonly action: FirstLookAction };

export const isFirstLookSchedule = (
  schedule: Schedule
): schedule is FirstLookSchedule => schedule.action._tag === "FirstLook";

interface FiredFirstLook {
  readonly ownerId: OwnerId;
  readonly behavior: BehaviorConfig;
  readonly event: ScheduleFiredEvent;
  readonly schedule: FirstLookSchedule;
}

interface LookRun extends FiredFirstLook {
  readonly services: readonly LookedAtService[];
  readonly names: readonly string[];
  readonly marker: WriteBackMarker;
  readonly session: SideSession;
}

const isStillDueNow = Effect.fnUntraced(function* isStillDueNow({
  scheduleId,
  dueAt,
}: ScheduleFiredEvent) {
  const schedule = yield* (yield* Schedules).byId(scheduleId);
  return Option.exists(
    schedule,
    ({ state, nextDueAt }) =>
      state === "active" && DateTime.formatIso(nextDueAt) === dueAt
  );
});

const readyServicesOf = Effect.fnUntraced(function* readyServicesOf(
  catalogIds: readonly string[]
) {
  const connections = yield* McpConnections;
  const lookedAt = yield* catalogIdsLookedAt;
  const ready = new Set(
    (yield* connections.states).flatMap(({ catalogId, state }) =>
      state === "ready" ? [catalogId] : []
    )
  );
  return catalogIds.flatMap((catalogId): readonly LookedAtService[] => {
    const entry = mcpEntryOf(connections.catalog, catalogId);
    return entry !== undefined &&
      ready.has(catalogId) &&
      !lookedAt.has(catalogId)
      ? [entry]
      : [];
  });
});

const outcomeOfEndedSend = ({ _tag }: DeliveryState): FirstLookOutcome => {
  switch (_tag) {
    case "Sent":
    case "Silent": {
      return "reported";
    }
    case "FailedNoticePending":
    case "FailedNoticeSent":
    case "FailedNoticeRefused":
    case "FailedNoticeUnconfirmed": {
      return "failed";
    }
    default: {
      return "not_delivered";
    }
  }
};

const endOf = (
  { event, schedule }: FiredFirstLook,
  outcome: FirstLookOutcome
) => endFirstLook({ event, catalogIds: schedule.action.catalogIds, outcome });

const tellCostLimit = Effect.fnUntraced(function* tellCostLimit(
  run: LookRun,
  status: WindowStatus
) {
  const { ownerId, event, names, marker } = run;
  const text = firstLookCostLimitText(names, costLimitReachedText(status));
  yield* recordCostLimitReached({
    ownerId,
    eventId: event.eventId,
    status,
    turnKind: "scheduled_task",
  });
  const delivery = yield* send(event, text);
  if (delivery._tag === "Failed") {
    yield* endOf(run, "not_delivered");
    yield* fail(event, "scheduled_task", sendFailureOf(delivery));
    return;
  }
  yield* rememberCodeText({ eventId: event.eventId, marker, text });
  yield* endOf(run, "cost_limit");
  yield* (yield* Inbox).markDone([event]);
});

const restartWhenAServiceJoined = (event: ScheduleFiredEvent) =>
  Effect.fnUntraced(function* restartWhenAServiceJoinedEffect(
    restartsDone: number
  ) {
    return (yield* isStillDueNow(event))
      ? Option.none<Restart>()
      : Option.some<Restart>({
          coveredEventIds: [event.eventId],
          newEventIds: [],
          restartCount: restartsDone + 1,
        });
  });

const lookAt = Effect.fnUntraced(function* lookAt(run: LookRun) {
  const { ownerId, behavior, event, services, names, session } = run;
  const inbox = yield* Inbox;
  const result = yield* runModelTurn({
    ownerId,
    behavior,
    session,
    kind: {
      task: "scheduled_task",
      event,
      inputs: [
        {
          role: "user",
          content: firstLookRequest(
            services.map(({ displayName }) => displayName)
          ),
        },
      ],
      instructions: [firstLookInstructions],
      tools: yield* session.toolsFor(event.eventId),
      trustLevel: "owner",
      startedBy: "owner",
      approvals: {
        _tag: "Propose",
        origin: {
          _tag: "SideSessionRun",
          runEventId: event.eventId,
          ofFirstLook: true,
        },
      },
      runWithoutOwnerWords: true,
      needsTextReply: true,
      textAfterSteps: withUnreadServicesTold(services),
      restartBeforeDelivery: restartWhenAServiceJoined(event),
      prepare: Effect.succeed({
        ...unpreparedTurn,
        situation: [firstLookSection(services)],
      }),
      traceOf: (model) => scheduledTaskTraceOf({ event, ...model }),
    },
  });
  switch (result._tag) {
    case "Sent":
    case "Silent": {
      yield* endOf(run, "reported");
      yield* inbox.markDone([event]);
      break;
    }
    case "Superseded": {
      yield* inbox.markDone([event]);
      break;
    }
    case "Failed": {
      if (!(yield* isStillDueNow(event))) {
        yield* inbox.markDone([event]);
        break;
      }
      yield* recordFailure(event, "scheduled_task", result.failure);
      yield* endOf(run, "failed");
      yield* sendFailureNotice({
        event,
        session,
        text: firstLookFailureText(names),
      });
      break;
    }
    case "SendFailed": {
      yield* endOf(run, "not_delivered");
      yield* fail(event, "scheduled_task", result.failure);
      break;
    }
    case "Held": {
      break;
    }
    default: {
      return result satisfies never;
    }
  }
});

const namesOfAction = Effect.fnUntraced(function* namesOfAction({
  catalogIds,
}: FirstLookAction) {
  const { catalog } = yield* McpConnections;
  return catalogIds.map(
    (catalogId) => mcpEntryOf(catalog, catalogId)?.displayName ?? catalogId
  );
});

const takeFirstLook = Effect.fnUntraced(function* takeFirstLook(
  fired: FiredFirstLook
) {
  const { behavior: ownerBehavior, event, schedule } = fired;
  const { action } = schedule;
  const behavior = {
    ...ownerBehavior,
    maxProposalsPerRun: maxFirstLookOffers,
  };
  const inbox = yield* Inbox;
  const progress = yield* TurnProgress;
  const marker = yield* progress.keepWriteBackMarker(
    event.eventId,
    yield* writeBackMarkerOf(behavior, event, Option.some(schedule))
  );
  const state = yield* deliveryStateOf(event.eventId);
  if (state._tag !== "Unsent") {
    yield* endOf(fired, outcomeOfEndedSend(state));
  }
  const actionNames = yield* namesOfAction(action);
  const outcome = yield* settleFromJournal(event, {
    turnKind: "scheduled_task",
    resumeUnsent: () => Effect.succeed("unanswered" as const),
    failureNoticeText: () =>
      Effect.succeed<string | undefined>(firstLookFailureText(actionNames)),
    session: firstLookSession(behavior, marker, actionNames),
    trustLevel: "owner",
    inputs: [],
  });
  if (outcome === "settled") {
    return;
  }
  if (!(yield* isStillDueNow(event))) {
    yield* inbox.markDone([event]);
    return;
  }
  const services = yield* readyServicesOf(action.catalogIds);
  if (services.length === 0) {
    yield* endOf(fired, "no_service_left");
    yield* inbox.markDone([event]);
    return;
  }
  const names = services.map(({ displayName }) => displayName);
  const run = {
    ...fired,
    behavior,
    services,
    names,
    marker,
    session: firstLookSession(behavior, marker, names),
  };
  const reached =
    (yield* progress.usedStepCount(event.eventId)) === 0
      ? yield* reachedCostLimit(behavior)
      : undefined;
  yield* reached === undefined ? lookAt(run) : tellCostLimit(run, reached);
});

export const handleFiredFirstLook = (fired: FiredFirstLook) =>
  takeFirstLook(fired).pipe(
    Effect.andThen(sendVoiceCardWhenDue(fired.behavior))
  );
