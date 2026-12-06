import { Effect, Option, Schema } from "effect";

import {
  isChoiceProposal,
  selectedChoiceOf,
} from "../approval/pending-approval.ts";
import type { PendingApproval } from "../approval/pending-approval.ts";
import {
  answerCheckInToolName,
  CheckInAnswerInput,
} from "../routine/answer-check-in-tool.ts";
import type { CheckInAnswerCall } from "../routine/answer-check-in-tool.ts";
import { periodText } from "../routine/routine-period.ts";
import { Routines } from "../routine/routines.ts";
import type { WeekProgress } from "../routine/routines.ts";
import { Conversation } from "./conversation.ts";
import { deliveryStateOf, send } from "./delivery.ts";
import { Inbox } from "./inbox.ts";
import type { ApprovalAnsweredEvent } from "./inbox.ts";

const decodeAnswer = Schema.decodeUnknownOption(CheckInAnswerInput);

export const checkInAnswerOf = (
  approval: PendingApproval
): Option.Option<CheckInAnswerCall> => {
  if (!isChoiceProposal(approval)) {
    return Option.none();
  }
  const [action, ...others] = selectedChoiceOf(approval)?.actions ?? [];
  return action?.toolName === answerCheckInToolName && others.length === 0
    ? decodeAnswer(action.frozenInput)
    : Option.none();
};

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

const checkInReplyText = Effect.fnUntraced(function* checkInReplyText(
  answer: CheckInAnswerCall
) {
  const routines = yield* Routines;
  const routine = yield* routines.byId(answer.routineId);
  const done = yield* routines.answeredDone(answer.routineId, answer.period);
  const [tracker] = Option.isSome(routine) ? routine.value.trackers : [];
  if (Option.isNone(done) || tracker === undefined) {
    return checkInNotLoggedLine;
  }
  return loggedLineOf(
    answer,
    done.value,
    yield* routines.weekProgress(tracker.trackerId, answer.period)
  );
});

export interface CheckInReply {
  readonly event: ApprovalAnsweredEvent;
  readonly approval: PendingApproval;
}

export const answerWithCheckInReply = Effect.fnUntraced(
  function* answerWithCheckInReply({ event, approval }: CheckInReply) {
    const answer = checkInAnswerOf(approval);
    if (Option.isNone(answer)) {
      return false;
    }
    const inbox = yield* Inbox;
    const conversation = yield* Conversation;
    const earlier = yield* deliveryStateOf(event.eventId);
    if (earlier._tag !== "Unsent" && earlier._tag !== "Sent") {
      yield* inbox.markDone([event]);
      return true;
    }
    const text =
      earlier._tag === "Sent" && earlier.text !== undefined
        ? earlier.text
        : yield* checkInReplyText(answer.value);
    const delivery =
      earlier._tag === "Sent" ? earlier : yield* send(event, text);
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
