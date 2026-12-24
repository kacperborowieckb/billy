import { DateTime, Effect, Option } from "effect";
import type { NonEmptyReadonlyArray } from "effect/Array";

import { approvalRequestOf } from "../approval/approval-request.ts";
import { checkInToolCallIdOf } from "../approval/check-in-card.ts";
import {
  draftApprovalOf,
  PendingApprovals,
} from "../approval/pending-approvals.ts";
import type { DraftApproval } from "../approval/pending-approvals.ts";
import type { ProposalOffer, ProposedAction } from "../approval/proposal.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { trustLevelOfContent, unmarkUntrustedContent } from "../notes/note.ts";
import type { OwnerId } from "../owner-id.ts";
import { decideCheckIn } from "../proactive/proactive-gate.ts";
import { ProactiveMessages } from "../proactive/proactive-messages.ts";
import {
  answerCheckInToolName,
  checkInLineOf,
} from "../routine/answer-check-in-tool.ts";
import type { CheckInAnswerCall } from "../routine/answer-check-in-tool.ts";
import { isDueOn } from "../routine/check-in-rhythm.ts";
import { nudgeAfterMisses } from "../routine/routine-manifest.ts";
import { checkInPeriodOf, periodText } from "../routine/routine-period.ts";
import { routineLabelOf } from "../routine/routine-presentation.ts";
import { isPausedOn } from "../routine/routine-state.ts";
import { Routines } from "../routine/routines.ts";
import type { StoredRoutine } from "../routine/routines.ts";
import {
  snoozeCheckInToolName,
  snoozeLineOf,
} from "../routine/snooze-check-in-tool.ts";
import type {
  CheckInSnooze,
  SnoozeCheckInCall,
} from "../routine/snooze-check-in-tool.ts";
import type { CheckIn } from "../schedule/schedule-action.ts";
import type { Schedule } from "../schedule/schedule.ts";
import { Schedules } from "../schedule/schedules.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { sendWithApprovals } from "./delivery-send.ts";
import { fail } from "./delivery.ts";
import { foldProactiveMessage } from "./fired-fold.ts";
import { holdProactiveMessage } from "./fired-hold.ts";
import { completeMergedSchedules, mergeOnce } from "./fired-merge.ts";
import type { MergedSchedule } from "./fired-merge.ts";
import { recordProactiveMessageSent } from "./fired-proactive.ts";
import { Inbox } from "./inbox.ts";
import type { ScheduleFiredEvent } from "./inbox.ts";
import { replied } from "./stored-turn.ts";
import { sendFailureOf } from "./turn-failure.ts";
import { TurnProgress } from "./turn-progress.ts";
import type { TurnSession } from "./turn-session.ts";

export const checkInChoiceNames = {
  done: "Done",
  skipped: "Skip",
  later: "Later",
  tomorrow: "Tomorrow",
} as const;

export interface DueCheckIn {
  readonly scheduleId: string;
  readonly routine: StoredRoutine;
  readonly period: string;
  readonly nudge: boolean;
}

const nudgeText = `The last ${nudgeAfterMisses} check-ins had no answer, and that is fine.`;

const dueLineOf = ({ routine, period }: DueCheckIn) =>
  `${routineLabelOf(routine)}, ${periodText(period)}`;

export const checkInTextOf = (checkIns: NonEmptyReadonlyArray<DueCheckIn>) => {
  const [first, ...others] = checkIns;
  if (others.length === 0) {
    return [
      `Check-in: ${dueLineOf(first)}.`,
      ...(first.nudge ? [nudgeText] : []),
      "Did you do it?",
    ].join(" ");
  }
  return [
    "Check-ins:",
    ...checkIns.map(
      (checkIn) =>
        `- ${dueLineOf(checkIn)}${checkIn.nudge ? `. ${nudgeText}` : ""}`
    ),
    "Did you do them?",
  ].join("\n");
};

const answerActionOf = (call: CheckInAnswerCall): ProposedAction => ({
  toolName: answerCheckInToolName,
  frozenInput: call,
  summary: checkInLineOf(call),
  shortLine: unmarkUntrustedContent(checkInLineOf(call)),
  callClass: "Undoable",
  quick: true,
});

const snoozeActionOf = (call: SnoozeCheckInCall): ProposedAction => ({
  toolName: snoozeCheckInToolName,
  frozenInput: call,
  summary: snoozeLineOf(call),
  shortLine: unmarkUntrustedContent(snoozeLineOf(call)),
  callClass: "Undoable",
  quick: true,
});

export const checkInOfferOf = (
  routine: StoredRoutine,
  period: string
): ProposalOffer => {
  const answerOf = (answer: CheckInAnswerCall["answer"]) =>
    answerActionOf({
      routineId: routine.routineId,
      routineVersion: routine.version,
      routineName: routineLabelOf(routine),
      period,
      answer,
    });
  const snoozeOf = (snooze: CheckInSnooze) =>
    snoozeActionOf({
      routineId: routine.routineId,
      routineVersion: routine.version,
      routineName: routineLabelOf(routine),
      checkInTime: routine.checkIn.time,
      period,
      snooze,
    });
  return {
    choices: [
      { name: checkInChoiceNames.done, actions: [answerOf("done")] },
      { name: checkInChoiceNames.skipped, actions: [answerOf("skipped")] },
      { name: checkInChoiceNames.later, actions: [snoozeOf("later")] },
      { name: checkInChoiceNames.tomorrow, actions: [snoozeOf("tomorrow")] },
    ],
  };
};

const checkInDraftOf = Effect.fnUntraced(function* checkInDraftOf(
  behavior: BehaviorConfig,
  event: ScheduleFiredEvent,
  checkIn: DueCheckIn
) {
  const pendingApprovals = yield* PendingApprovals;
  const toolCallId = checkInToolCallIdOf(event.eventId, checkIn.scheduleId);
  const earlier = (yield* pendingApprovals.forTurn(event.eventId)).find(
    (approval) =>
      approval.state === "draft" && approval.toolCallId === toolCallId
  );
  if (earlier !== undefined) {
    return draftApprovalOf(earlier);
  }
  return yield* pendingApprovals.draftProposal({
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
    proposal: checkInOfferOf(checkIn.routine, checkIn.period),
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

const completeAll = Effect.fnUntraced(function* completeAll(
  event: ScheduleFiredEvent
) {
  const schedules = yield* Schedules;
  yield* completeMergedSchedules(event.eventId);
  yield* schedules.complete(event.scheduleId, event.dueAt, event.eventId);
});

const endWithoutSend = Effect.fnUntraced(function* endWithoutSend(
  event: ScheduleFiredEvent
) {
  const inbox = yield* Inbox;
  yield* completeAll(event);
  yield* inbox.markDone([event]);
  return "nothing_due" as const;
});

const sendCheckIns = Effect.fnUntraced(function* sendCheckIns(
  { ownerId, behavior, event, session }: CheckInDelivery,
  checkIns: NonEmptyReadonlyArray<DueCheckIn>
) {
  const inbox = yield* Inbox;
  const pendingApprovals = yield* PendingApprovals;
  const proactiveMessages = yield* ProactiveMessages;
  yield* proactiveMessages.plan(event.eventId, []);
  const [first, ...others] = checkIns;
  const firstDraft: DraftApproval = yield* checkInDraftOf(
    behavior,
    event,
    first
  );
  const otherDrafts = yield* Effect.forEach(others, (checkIn) =>
    checkInDraftOf(behavior, event, checkIn)
  );
  const text = checkInTextOf(checkIns);
  yield* (yield* TurnProgress).recordTurnContext(event.eventId, {
    text: "",
    sourceConnections: [],
    startTrustLevel: trustLevelOfContent(text),
  });
  const delivery = yield* sendWithApprovals({
    event,
    text: unmarkUntrustedContent(text),
    approvals: [
      approvalRequestOf(firstDraft),
      ...otherDrafts.map((draft) => approvalRequestOf(draft)),
    ],
    replyTo: event,
  });
  yield* completeAll(event);
  if (delivery._tag === "Failed") {
    yield* pendingApprovals.dropDrafts(event.eventId);
    yield* fail(event, "proactive", sendFailureOf(delivery));
    return "failed" as const;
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
    ownTrustLevel: "owner",
  });
  yield* inbox.markDone([event]);
  return "work_done" as const;
});

type FiredCheckIn = MergedSchedule;

const checkInActionOf = ({ action }: Schedule) =>
  action._tag === "CheckIn" ? Option.some(action) : Option.none<CheckIn>();

const periodOf = (
  { schedule, dueAt }: FiredCheckIn,
  action: CheckIn,
  routine: StoredRoutine
) => {
  if (action.period !== undefined) {
    return Option.some(action.period);
  }
  return schedule.repeat === undefined
    ? Option.none<string>()
    : Option.some(
        checkInPeriodOf(
          DateTime.makeUnsafe(dueAt),
          routine.checkIn.time,
          schedule.repeat.timeZone
        )
      );
};

const asksOn = Effect.fnUntraced(function* asksOn(
  routine: StoredRoutine,
  period: string,
  isSnoozed: boolean
) {
  const routines = yield* Routines;
  if (isPausedOn(routine, period)) {
    return false;
  }
  if (!isSnoozed && !isDueOn(routine.checkIn.rhythm, period)) {
    return false;
  }
  if (yield* routines.isAnswered(routine.routineId, routine.version, period)) {
    return false;
  }
  return !(
    routine.checkIn.onlyIfNotLogged &&
    (yield* routines.isLoggedOn(routine.routineId, period))
  );
});

const nudgesOn = Effect.fnUntraced(function* nudgesOn(
  behavior: BehaviorConfig,
  routine: StoredRoutine,
  period: string
) {
  const timeZone = yield* ownerTimeZone(behavior);
  if (!routine.checkIn.nudge || Option.isNone(timeZone)) {
    return false;
  }
  const routines = yield* Routines;
  return (
    (yield* routines.missesBefore(
      routine.routineId,
      period,
      timeZone.value
    )) === nudgeAfterMisses
  );
});

const dueCheckInOf = Effect.fnUntraced(function* dueCheckInOf(
  behavior: BehaviorConfig,
  fired: FiredCheckIn
) {
  const routines = yield* Routines;
  const action = checkInActionOf(fired.schedule);
  if (Option.isNone(action)) {
    return Option.none<DueCheckIn>();
  }
  const routine = yield* routines.byId(action.value.routineId);
  if (Option.isNone(routine)) {
    return Option.none<DueCheckIn>();
  }
  const period = periodOf(fired, action.value, routine.value);
  if (
    Option.isNone(period) ||
    !(yield* asksOn(
      routine.value,
      period.value,
      action.value.period !== undefined
    ))
  ) {
    return Option.none<DueCheckIn>();
  }
  return Option.some<DueCheckIn>({
    scheduleId: fired.schedule.scheduleId,
    routine: routine.value,
    period: period.value,
    nudge: yield* nudgesOn(behavior, routine.value, period.value),
  });
});

const checkInsDueWith = Effect.fnUntraced(function* checkInsDueWith(
  behavior: Pick<BehaviorConfig, "proactiveMergeWindowMillis">,
  lead: Schedule
) {
  const schedules = yield* Schedules;
  const due = yield* schedules.activeCheckInsDueBy(
    DateTime.add(yield* DateTime.now, {
      milliseconds: behavior.proactiveMergeWindowMillis,
    })
  );
  return due
    .filter(({ scheduleId }) => scheduleId !== lead.scheduleId)
    .map((schedule): MergedSchedule => ({
      schedule,
      dueAt: DateTime.formatIso(schedule.nextDueAt),
    }));
});

const isNewPeriod = (
  checkIn: DueCheckIn,
  index: number,
  checkIns: readonly DueCheckIn[]
) =>
  checkIns.findIndex(
    ({ routine, period }) =>
      routine.routineId === checkIn.routine.routineId &&
      period === checkIn.period
  ) === index;

const deliverCheckIn = Effect.fnUntraced(function* deliverCheckIn(
  delivery: CheckInDelivery
) {
  const { behavior, event, schedule } = delivery;
  const merged = yield* mergeOnce(event, checkInsDueWith(behavior, schedule));
  const fired: readonly FiredCheckIn[] = [
    { schedule, dueAt: event.dueAt },
    ...merged,
  ];
  const due = yield* Effect.forEach(fired, (checkIn) =>
    dueCheckInOf(behavior, checkIn)
  );
  const checkIns = due.flatMap(Option.toArray).filter(isNewPeriod);
  const [first, ...others] = checkIns;
  if (first === undefined) {
    return yield* endWithoutSend(event);
  }
  return yield* sendCheckIns(delivery, [first, ...others]);
});

export const runCheckIn = Effect.fnUntraced(function* runCheckIn(
  delivery: CheckInDelivery
) {
  const { ownerId, behavior, event } = delivery;
  const decision = yield* decideCheckIn(behavior);
  if (decision._tag === "FoldIntoBrief") {
    return yield* foldProactiveMessage({ ownerId, event, ...decision });
  }
  if (decision._tag === "Hold") {
    return yield* holdProactiveMessage({ event, ...decision });
  }
  return yield* deliverCheckIn(delivery);
});
