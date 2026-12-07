import { Effect, Option, Schema } from "effect";

import {
  isChoiceProposal,
  selectedChoiceOf,
} from "../approval/pending-approval.ts";
import type { PendingApproval } from "../approval/pending-approval.ts";
import { entryNewsOf } from "../coaching/entry-news.ts";
import { unmarkUntrustedContent } from "../notes/note.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import {
  answerCheckInToolName,
  CheckInAnswerInput,
} from "../routine/answer-check-in-tool.ts";
import type { CheckInAnswerCall } from "../routine/answer-check-in-tool.ts";
import { periodText } from "../routine/routine-period.ts";
import { Routines } from "../routine/routines.ts";
import type { WeekProgress } from "../routine/routines.ts";
import {
  snoozeCheckInToolName,
  SnoozeCheckInInput,
  snoozeWhenText,
} from "../routine/snooze-check-in-tool.ts";
import type { SnoozeCheckInCall } from "../routine/snooze-check-in-tool.ts";
import { Conversation } from "./conversation.ts";
import { deliveryStateOf, send } from "./delivery.ts";
import { Inbox } from "./inbox.ts";
import type { ApprovalAnsweredEvent } from "./inbox.ts";

const decodeAnswer = Schema.decodeUnknownOption(CheckInAnswerInput);

const decodeSnooze = Schema.decodeUnknownOption(SnoozeCheckInInput);

export type CheckInTap =
  | { readonly _tag: "Answer"; readonly call: CheckInAnswerCall }
  | { readonly _tag: "Snooze"; readonly call: SnoozeCheckInCall };

export const checkInTapOf = (
  approval: PendingApproval
): Option.Option<CheckInTap> => {
  if (!isChoiceProposal(approval)) {
    return Option.none();
  }
  const [action, ...others] = selectedChoiceOf(approval)?.actions ?? [];
  if (action === undefined || others.length > 0) {
    return Option.none();
  }
  switch (action.toolName) {
    case answerCheckInToolName: {
      return decodeAnswer(action.frozenInput).pipe(
        Option.map((call): CheckInTap => ({ _tag: "Answer", call }))
      );
    }
    case snoozeCheckInToolName: {
      return decodeSnooze(action.frozenInput).pipe(
        Option.map((call): CheckInTap => ({ _tag: "Snooze", call }))
      );
    }
    default: {
      return Option.none();
    }
  }
};

export const checkInNotMovedLine =
  "I could not move this check-in: the Routine changed or is gone.";

export const snoozedLineOf = (call: SnoozeCheckInCall) =>
  `Moved: ${call.routineName}, ${periodText(call.period)}. I will ask again ${snoozeWhenText(call)}.`;

export const checkInNotLoggedLine =
  "I could not log this check-in: the Routine changed or is gone.";

export const loggedLineOf = (
  { routineName, period }: Pick<CheckInAnswerCall, "routineName" | "period">,
  done: boolean,
  { streak, doneThisWeek, daysThisWeek }: WeekProgress
) => {
  const week = `${doneThisWeek} of ${daysThisWeek} this week.`;
  const day = `${routineName}, ${periodText(period)}`;
  return done
    ? `Logged: ${day}. Streak ${streak}, ${week}`
    : `Skipped: ${day}. ${week}`;
};

const answerReplyText = Effect.fnUntraced(function* answerReplyText(
  answer: CheckInAnswerCall
) {
  const routines = yield* Routines;
  const preferences = yield* OwnerPreferences;
  const routine = yield* routines.byId(answer.routineId);
  const answered = yield* routines.answeredEntry(
    answer.routineId,
    answer.period
  );
  const [tracker] = Option.isSome(routine) ? routine.value.trackers : [];
  if (
    Option.isNone(answered) ||
    Option.isNone(routine) ||
    tracker === undefined
  ) {
    return checkInNotLoggedLine;
  }
  const line = loggedLineOf(
    answer,
    answered.value.done,
    yield* routines.weekProgress(tracker.trackerId, answer.period)
  );
  const news = yield* entryNewsOf({
    routines,
    routine: routine.value,
    entryId: answered.value.entryId,
    period: answer.period,
    ownerLevel: yield* preferences.coachingLevel,
    mutedKinds: yield* preferences.mutedCoachingKinds,
  });
  return [line, ...news].join(" ");
});

const snoozeReplyText = Effect.fnUntraced(function* snoozeReplyText(
  snooze: SnoozeCheckInCall
) {
  const routines = yield* Routines;
  const routine = yield* routines.byId(snooze.routineId);
  return Option.exists(
    routine,
    ({ version }) => version === snooze.routineVersion
  )
    ? snoozedLineOf(snooze)
    : checkInNotMovedLine;
});

const checkInReplyText = (tap: CheckInTap) =>
  tap._tag === "Answer" ? answerReplyText(tap.call) : snoozeReplyText(tap.call);

export interface CheckInReply {
  readonly event: ApprovalAnsweredEvent;
  readonly approval: PendingApproval;
}

export const answerWithCheckInReply = Effect.fnUntraced(
  function* answerWithCheckInReply({ event, approval }: CheckInReply) {
    const tap = checkInTapOf(approval);
    if (Option.isNone(tap)) {
      return false;
    }
    const inbox = yield* Inbox;
    const conversation = yield* Conversation;
    const earlier = yield* deliveryStateOf(event.eventId);
    if (earlier._tag !== "Unsent" && earlier._tag !== "Sent") {
      yield* inbox.markDone([event]);
      return true;
    }
    const text = yield* checkInReplyText(tap.value);
    const delivery =
      earlier._tag === "Sent"
        ? earlier
        : yield* send(event, unmarkUntrustedContent(text));
    if (delivery._tag === "Failed") {
      yield* inbox.markFailed([event]);
      return true;
    }
    yield* conversation.append({
      eventId: event.eventId,
      recordedAs: `${event.eventId}:check-in-reply`,
      rows: [
        {
          kind: "receipt",
          message: { role: "assistant", content: text },
          trustLevel: "owner",
          sourceConnections: [],
        },
      ],
    });
    yield* inbox.markDone([event]);
    return true;
  }
);
