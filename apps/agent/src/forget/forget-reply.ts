import { Effect, Option } from "effect";

import { countOf } from "../approval/approval-summary.ts";
import type { PendingApproval } from "../approval/pending-approval.ts";
import { Conversation } from "../personal-agent/conversation.ts";
import {
  deliveryStateOf,
  failOutsideModelTurn,
  recordUnconfirmedSend,
  send,
} from "../personal-agent/delivery.ts";
import { Inbox } from "../personal-agent/inbox.ts";
import type { ApprovalAnsweredEvent } from "../personal-agent/inbox.ts";
import {
  sendFailureOf,
  unconfirmedSend,
} from "../personal-agent/turn-failure.ts";
import { forgetStaysLines } from "./forget-preview-text.ts";
import { decodeForgottenResult } from "./forget-result.ts";
import type { ForgottenResult } from "./forget-result.ts";

export const forgetReplyText = ({
  notes,
  profileEntries,
  cancelledSchedules,
  cancelledApprovals,
  cancelledEvents,
  turns,
  openSteps,
}: ForgottenResult) =>
  [
    `I deleted ${countOf(notes, "Note", "Notes")} and ${countOf(profileEntries, "Profile entry", "Profile entries")}.`,
    ...(cancelledSchedules + cancelledApprovals + cancelledEvents === 0
      ? []
      : [
          `I cancelled ${countOf(cancelledSchedules, "Schedule", "Schedules")}, ${countOf(cancelledApprovals, "open Approval", "open Approvals")}, and ${countOf(cancelledEvents, "waiting message", "waiting messages")}.`,
        ]),
    `I emptied my records of ${countOf(turns, "chat Turn", "chat Turns")} that held them.`,
    ...(openSteps.length === 0
      ? []
      : [
          `This is not finished: ${openSteps.join(", ")}. I try again until it is done.`,
        ]),
    "",
    "This stays:",
    ...forgetStaysLines,
  ].join("\n");

export interface ForgetReply {
  readonly event: ApprovalAnsweredEvent;
  readonly approval: PendingApproval;
}

export const forgottenResultOf = ({ result }: PendingApproval) =>
  result === null ? Option.none() : decodeForgottenResult(result);

export const answerWithForgetReply = Effect.fnUntraced(
  function* answerWithForgetReply({ event, approval }: ForgetReply) {
    const forgotten =
      approval.kind === "forget_plan"
        ? forgottenResultOf(approval)
        : Option.none();
    if (Option.isNone(forgotten)) {
      return false;
    }
    const inbox = yield* Inbox;
    const conversation = yield* Conversation;
    const text = forgetReplyText(forgotten.value);
    const earlier = yield* deliveryStateOf(event.eventId);
    if (
      earlier._tag === "Unconfirmed" ||
      earlier._tag === "ReactionUnconfirmed"
    ) {
      yield* recordUnconfirmedSend(event);
      yield* failOutsideModelTurn(
        event,
        "reply",
        sendFailureOf(unconfirmedSend)
      );
      return true;
    }
    const delivery =
      earlier._tag === "Sent" ? earlier : yield* send(event, text);
    if (delivery._tag === "Failed") {
      yield* inbox.markFailed([event]);
      return true;
    }
    yield* conversation.append({
      eventId: event.eventId,
      recordedAs: `${event.eventId}:forget-receipt`,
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
