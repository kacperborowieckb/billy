import { Clock, DateTime, Effect, Option } from "effect";

import {
  draftApprovalOf,
  PendingApprovals,
} from "../approval/pending-approvals.ts";
import type { ProposalOffer } from "../approval/proposal.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { coachingOfferOf } from "../coaching/coaching-offer.ts";
import {
  coachingPlanFor,
  hasNothingToSend,
} from "../coaching/coaching-plan.ts";
import type { CoachingPlan } from "../coaching/coaching-plan.ts";
import { CoachingSignals } from "../coaching/coaching-signals.ts";
import {
  coachingInstructions,
  coachingPromptOf,
} from "../coaching/coaching-words.ts";
import type { OwnerId } from "../owner-id.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { decideCoaching } from "../proactive/proactive-gate.ts";
import { ProactiveMessages } from "../proactive/proactive-messages.ts";
import { routinesToolName } from "../routine/routine-tool-names.ts";
import { routinesTool } from "../routine/routines-tool.ts";
import type { Schedule } from "../schedule/schedule.ts";
import { Schedules } from "../schedule/schedules.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { agentToolServices } from "./agent-tool-services.ts";
import { fail } from "./delivery.ts";
import { scheduledTaskInputMessage } from "./event-message.ts";
import { foldProactiveMessage } from "./fired-fold.ts";
import { holdProactiveMessage } from "./fired-hold.ts";
import { recordProactiveMessageSent } from "./fired-proactive.ts";
import { Inbox } from "./inbox.ts";
import type { ScheduleFiredEvent } from "./inbox.ts";
import { runModelTurn } from "./model-turn.ts";
import {
  reachedCostLimit,
  skipProactiveRunAtCostLimit,
} from "./owner-cost-limit-gate.ts";
import { recordDeliveredProactiveMessage } from "./proactive-delivery.ts";
import { costSpentTodayUsd } from "./scheduled-task-budget.ts";
import type { TurnProgress } from "./turn-progress.ts";
import { proactiveTraceOf } from "./turn-record.ts";
import type { TurnSession } from "./turn-session.ts";

interface CoachingRun {
  readonly ownerId: OwnerId;
  readonly behavior: BehaviorConfig;
  readonly event: ScheduleFiredEvent;
  readonly schedule: Schedule;
  readonly session: TurnSession;
  readonly progress: TurnProgress["Service"];
}

const endWithoutSend = Effect.fnUntraced(function* endWithoutSend(
  event: ScheduleFiredEvent
) {
  const schedules = yield* Schedules;
  const inbox = yield* Inbox;
  yield* schedules.complete(event.scheduleId, event.dueAt, event.eventId);
  yield* inbox.markDone([event]);
});

const coachingDrafts = (
  behavior: BehaviorConfig,
  event: ScheduleFiredEvent,
  offer: Option.Option<ProposalOffer>
) =>
  Effect.gen(function* coachingDraftsEffect() {
    if (Option.isNone(offer)) {
      return [];
    }
    const pendingApprovals = yield* PendingApprovals;
    const toolCallId = `${event.eventId}:coaching`;
    const earlier = (yield* pendingApprovals.forTurn(event.eventId)).find(
      (approval) =>
        approval.state === "draft" && approval.toolCallId === toolCallId
    );
    if (earlier !== undefined) {
      return [draftApprovalOf(earlier)];
    }
    return [
      yield* pendingApprovals.draftProposal({
        turnEventId: event.eventId,
        toolCallId,
        trustLevel: "owner",
        expiresAt: DateTime.add(yield* DateTime.now, {
          milliseconds: behavior.proactiveResponseWindowMillis,
        }),
        origin: {
          _tag: "SideSessionRun",
          runEventId: event.eventId,
          proactiveMessageEventId: event.eventId,
        },
        proposal: offer.value,
      }),
    ];
  });

const signalKeysOf = ({ suggestions }: CoachingPlan) =>
  suggestions.map(({ key }) => key);

const writeCoachingMessage = Effect.fnUntraced(function* writeCoachingMessage(
  { ownerId, behavior, event, session }: CoachingRun,
  plan: CoachingPlan
) {
  const services = yield* agentToolServices;
  const inbox = yield* Inbox;
  const schedules = yield* Schedules;
  const signals = yield* CoachingSignals;
  const proactiveMessages = yield* ProactiveMessages;
  const startedAt = yield* Clock.currentTimeMillis;
  const costSpentBeforeUsd = yield* costSpentTodayUsd("proactive", behavior);
  yield* signals.assign(signalKeysOf(plan), event.eventId);
  yield* proactiveMessages.plan(event.eventId, []);
  const result = yield* runModelTurn({
    ownerId,
    behavior,
    session,
    kind: {
      task: "proactive",
      event,
      inputs: [scheduledTaskInputMessage(coachingPromptOf(plan))],
      instructions: [coachingInstructions],
      tools: {
        [routinesToolName]: routinesTool(
          {
            routines: services.routines,
            coaching: {
              preferences: services.preferences,
              signals: services.coachingSignals,
            },
            undos: services.undos,
            progress: services.progress,
            redactor: services.redactor,
            ownerTimeZone: ownerTimeZone(behavior).pipe(
              Effect.provideService(OwnerPreferences, services.preferences),
              Effect.orDie
            ),
          },
          event.eventId
        ),
      },
      trustLevel: "owner",
      codeDrafts: coachingDrafts(behavior, event, coachingOfferOf(plan)),
      tracesSendFailure: true,
      traceOf: (model) =>
        proactiveTraceOf({
          event,
          dailyCostBudgetUsd: behavior.proactiveDailyCostBudgetUsd,
          costSpentBeforeUsd,
          ...model,
        }),
    },
  });
  switch (result._tag) {
    case "Sent": {
      yield* recordDeliveredProactiveMessage({
        eventId: event.eventId,
        responseWindowMillis: behavior.proactiveResponseWindowMillis,
      });
      yield* schedules.complete(event.scheduleId, event.dueAt, event.eventId);
      yield* recordProactiveMessageSent(
        ownerId,
        event.eventId,
        (yield* Clock.currentTimeMillis) - startedAt
      );
      yield* signals.settleOutcomes;
      yield* inbox.markDone([event]);
      break;
    }
    case "Silent": {
      yield* schedules.complete(event.scheduleId, event.dueAt, event.eventId);
      yield* inbox.markDone([event]);
      break;
    }
    case "Failed":
    case "SendFailed": {
      yield* schedules.complete(event.scheduleId, event.dueAt, event.eventId);
      yield* fail(event, "proactive", result.failure);
      break;
    }
    case "Superseded": {
      break;
    }
    default: {
      return result satisfies never;
    }
  }
});

export const runCoaching = Effect.fnUntraced(function* runCoaching(
  run: CoachingRun
) {
  const { ownerId, behavior, event, schedule, progress } = run;
  if (schedule.repeat === undefined) {
    return yield* endWithoutSend(event);
  }
  const plan = yield* coachingPlanFor(schedule.repeat.timeZone);
  if (hasNothingToSend(plan)) {
    return yield* endWithoutSend(event);
  }
  const decision = yield* decideCoaching(behavior);
  if (decision._tag === "FoldIntoBrief") {
    return yield* foldProactiveMessage({ ownerId, event, ...decision });
  }
  if (decision._tag === "Hold") {
    return yield* holdProactiveMessage({ event, ...decision });
  }
  if ((yield* progress.usedStepCount(event.eventId)) === 0) {
    const reached = yield* reachedCostLimit(behavior);
    if (reached !== undefined) {
      return yield* skipProactiveRunAtCostLimit({
        ownerId,
        event,
        status: reached,
      });
    }
  }
  return yield* writeCoachingMessage(run, plan);
});
