import { Effect } from "effect";

import {
  isChoiceProposal,
  selectedChoiceOf,
} from "../approval/pending-approval.ts";
import type { PendingApproval } from "../approval/pending-approval.ts";
import { replyWithCodeLine } from "./code-reply.ts";
import type { ApprovalAnsweredEvent } from "./inbox.ts";

const replyOf = (approval: PendingApproval) => {
  const replies = isChoiceProposal(approval)
    ? selectedChoiceOf(approval)?.replies
    : undefined;
  if (replies === undefined) {
    return;
  }
  switch (approval.state) {
    case "executed": {
      return replies.executed;
    }
    case "failed": {
      return `${replies.failed}: ${approval.result ?? "no reason"}.`;
    }
    default: {
      return replies.unconfirmed;
    }
  }
};

export const answerWithOfferedReply = Effect.fnUntraced(
  function* answerWithOfferedReply({
    event,
    approval,
  }: {
    readonly event: ApprovalAnsweredEvent;
    readonly approval: PendingApproval;
  }) {
    const text = replyOf(approval);
    if (text === undefined) {
      return false;
    }
    yield* replyWithCodeLine({
      event,
      recordedAs: "offered-reply",
      text: Effect.succeed(text),
    });
    return true;
  }
);
