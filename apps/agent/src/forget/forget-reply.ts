import { Effect, Option } from "effect";

import { countOf } from "../approval/approval-summary.ts";
import type { PendingApproval } from "../approval/pending-approval.ts";
import { Conversation } from "../personal-agent/conversation.ts";
import { deliveryStateOf, send } from "../personal-agent/delivery.ts";
import { Inbox } from "../personal-agent/inbox.ts";
import type { ApprovalAnsweredEvent } from "../personal-agent/inbox.ts";
import { forgetStaysLines } from "./forget-preview-text.ts";
import { decodeForgottenResult } from "./forget-result.ts";
import type { ForgottenResult } from "./forget-result.ts";
import { openStepNamesOf, runOpenForgetSteps } from "./forget-steps.ts";

const recordsLine = ({
  notes,
  profileEntries,
  routines,
}: Pick<ForgottenResult, "notes" | "profileEntries" | "routines">) =>
  routines === 0
    ? `I deleted ${countOf(notes, "Note", "Notes")} and ${countOf(profileEntries, "Profile entry", "Profile entries")}.`
    : `I deleted ${countOf(notes, "Note", "Notes")}, ${countOf(profileEntries, "Profile entry", "Profile entries")}, and ${countOf(routines, "Routine", "Routines")}, with the check-ins and logged days.`;

export const forgetReplyText = ({
  notes,
  profileEntries,
  contactDetailValues,
  routines,
  cancelledSchedules,
  cancelledApprovals,
  cancelledEvents,
  turns,
  files,
  trackerEntries,
  watches,
  goalPlans,
  pages,
  changedPages,
  openSteps,
}: ForgottenResult) =>
  [
    ...(files === 0
      ? []
      : [
          `I deleted ${countOf(files, "File", "Files")} from my records, with the text that I read from ${files === 1 ? "it" : "them"}.`,
        ]),
    ...(trackerEntries === 0
      ? []
      : [
          `I deleted ${countOf(trackerEntries, "logged day", "logged days")} that came from ${files === 1 ? "the File" : "the Files"}.`,
        ]),
    ...(watches + goalPlans + contactDetailValues > 0 &&
    notes + profileEntries + routines === 0
      ? []
      : [recordsLine({ notes, profileEntries, routines })]),
    ...(contactDetailValues === 0
      ? []
      : [
          `I deleted ${countOf(contactDetailValues, "value", "values")} from your Contact Details.`,
        ]),
    ...(watches === 0
      ? []
      : [
          `I deleted ${countOf(watches, "watch", "watches")}, with what ${watches === 1 ? "it" : "they"} stored. ${watches === 1 ? "It checks" : "They check"} nothing more.`,
        ]),
    ...(goalPlans === 0
      ? []
      : [
          `I deleted ${countOf(goalPlans, "goal plan", "goal plans")}, with my notes, research, and links.`,
        ]),
    ...(pages === 0
      ? []
      : [
          `I deleted ${countOf(pages, "page", "pages")}, with the saved values and the picture. A card of ${pages === 1 ? "it" : "them"} in the chat opens nothing.`,
        ]),
    ...(changedPages === 0
      ? []
      : [
          `I deleted what ${countOf(changedPages, "other page", "other pages")} saved from them.`,
        ]),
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

const finishOpenSteps = Effect.fnUntraced(function* finishOpenSteps(
  result: ForgottenResult
) {
  if (result.openSteps.length === 0 || result.forgetId === undefined) {
    return result;
  }
  yield* runOpenForgetSteps();
  const stillOpen = yield* openStepNamesOf(result.forgetId);
  return { ...result, openSteps: stillOpen };
});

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
    const text = forgetReplyText(yield* finishOpenSteps(forgotten.value));
    const earlier = yield* deliveryStateOf(event.eventId);
    if (earlier._tag !== "Unsent" && earlier._tag !== "Sent") {
      return false;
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
