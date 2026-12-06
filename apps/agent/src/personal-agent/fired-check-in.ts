import { DateTime, Effect, Option } from "effect";

import { approvalRequestOf } from "../approval/approval-request.ts";
import {
  draftApprovalOf,
  PendingApprovals,
} from "../approval/pending-approvals.ts";
import type { DraftApproval } from "../approval/pending-approvals.ts";
import type { ProposalOffer, ProposedAction } from "../approval/proposal.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { OwnerId } from "../owner-id.ts";
import { ProactiveMessages } from "../proactive/proactive-messages.ts";
import {
  answerCheckInToolName,
  checkInLineOf,
} from "../routine/answer-check-in-tool.ts";
import type { CheckInAnswerCall } from "../routine/answer-check-in-tool.ts";
import { checkInPeriodOf, periodText } from "../routine/routine-period.ts";
import { routineLabelOf } from "../routine/routine-presentation.ts";
import { isPausedOn } from "../routine/routine-state.ts";
import { Routines } from "../routine/routines.ts";
import type { StoredRoutine } from "../routine/routines.ts";
import type { CheckIn } from "../schedule/schedule-action.ts";
import type { Schedule } from "../schedule/schedule.ts";
import { Schedules } from "../schedule/schedules.ts";
import { sendWithApprovals } from "./delivery-send.ts";
import { fail } from "./delivery.ts";
import { recordProactiveMessageSent } from "./fired-proactive.ts";
import { Inbox } from "./inbox.ts";
import type { ScheduleFiredEvent } from "./inbox.ts";
import { replied } from "./stored-turn.ts";
import { sendFailureOf } from "./turn-failure.ts";
import type { TurnSession } from "./turn-session.ts";

export const checkInChoiceNames = { done: "Done", skipped: "Skip" } as const;

export const checkInTextOf = (routine: StoredRoutine, period: string) =>
  `Check-in: ${routineLabelOf(routine)}, ${periodText(period)}. Did you do it?`;

const answerActionOf = (call: CheckInAnswerCall): ProposedAction => ({
  toolName: answerCheckInToolName,
  frozenInput: call,
  summary: checkInLineOf(call),
  riskClass: "change",
  quick: true,
});

export const checkInOfferOf = (
  routine: StoredRoutine,
  period: string
): ProposalOffer => {
  const callOf = (answer: CheckInAnswerCall["answer"]) =>
    answerActionOf({
      routineId: routine.routineId,
      routineVersion: routine.version,
      routineName: routineLabelOf(routine),
      period,
      answer,
    });
  return {
    choices: [
      { name: checkInChoiceNames.done, actions: [callOf("done")] },
      { name: checkInChoiceNames.skipped, actions: [callOf("skipped")] },
    ],
  };
};

const checkInDraftOf = Effect.fnUntraced(function* checkInDraftOf(
  behavior: BehaviorConfig,
  event: ScheduleFiredEvent,
  proposal: ProposalOffer
) {
  const pendingApprovals = yield* PendingApprovals;
  const earlier = (yield* pendingApprovals.forTurn(event.eventId)).find(
    ({ state }) => state === "draft"
  );
  if (earlier !== undefined) {
    return draftApprovalOf(earlier);
  }
  return yield* pendingApprovals.draftProposal({
    turnEventId: event.eventId,
    toolCallId: `${event.eventId}:check-in`,
    trustLevel: "owner",
    expiresAt: DateTime.add(yield* DateTime.now, {
      milliseconds: behavior.proactiveResponseWindowMillis,
    }),
    origin: {
      _tag: "SideSessionRun",
      runEventId: event.eventId,
      proactiveMessageEventId: event.eventId,
    },
    proposal,
  });
});

interface CheckInDelivery {
  readonly ownerId: OwnerId;
  readonly behavior: BehaviorConfig;
  readonly event: ScheduleFiredEvent;
  readonly action: CheckIn;
  readonly schedule: Schedule;
  readonly session: TurnSession;
}

const endWithoutSend = Effect.fnUntraced(function* endWithoutSend(
  event: ScheduleFiredEvent
) {
  const schedules = yield* Schedules;
  const inbox = yield* Inbox;
  yield* schedules.complete(event.scheduleId, event.dueAt, event.eventId);
  yield* inbox.markDone([event]);
});

const sendCheckIn = Effect.fnUntraced(function* sendCheckIn(
  { ownerId, behavior, event, session }: CheckInDelivery,
  routine: StoredRoutine,
  period: string
) {
  const inbox = yield* Inbox;
  const schedules = yield* Schedules;
  const pendingApprovals = yield* PendingApprovals;
  const proactiveMessages = yield* ProactiveMessages;
  yield* proactiveMessages.plan(event.eventId, []);
  const draft: DraftApproval = yield* checkInDraftOf(
    behavior,
    event,
    checkInOfferOf(routine, period)
  );
  const text = checkInTextOf(routine, period);
  const delivery = yield* sendWithApprovals({
    event,
    text,
    approvals: [approvalRequestOf(draft)],
    replyTo: event,
  });
  yield* schedules.complete(event.scheduleId, event.dueAt, event.eventId);
  if (delivery._tag === "Failed") {
    yield* pendingApprovals.dropDrafts(event.eventId);
    yield* fail(event, "proactive", sendFailureOf(delivery));
    return;
  }
  yield* proactiveMessages.recordSent(
    event.eventId,
    delivery.channelMessageId,
    behavior.proactiveResponseWindowMillis
  );
  yield* recordProactiveMessageSent(ownerId, event.eventId, 0);
  yield* session.commit({
    eventId: event.eventId,
    inputs: [],
    steps: [],
    ending: replied(text),
    trustLevel: "owner",
  });
  yield* inbox.markDone([event]);
});

export const deliverCheckIn = Effect.fnUntraced(function* deliverCheckIn(
  delivery: CheckInDelivery
) {
  const routines = yield* Routines;
  const { action, schedule, event } = delivery;
  const routine = yield* routines.byId(action.routineId);
  if (Option.isNone(routine) || schedule.repeat === undefined) {
    return yield* endWithoutSend(event);
  }
  const period = checkInPeriodOf(
    DateTime.makeUnsafe(event.dueAt),
    routine.value.checkIn.time,
    schedule.repeat.timeZone
  );
  if (
    isPausedOn(routine.value, period) ||
    (yield* routines.isAnswered(
      routine.value.routineId,
      routine.value.version,
      period
    ))
  ) {
    return yield* endWithoutSend(event);
  }
  return yield* sendCheckIn(delivery, routine.value, period);
});
