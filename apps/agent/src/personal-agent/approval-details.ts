import { Effect, Option } from "effect";

import { alreadyAnsweredNotice } from "../approval/approval-status.ts";
import { isBatch, isChoiceProposal } from "../approval/pending-approval.ts";
import type { PendingApproval } from "../approval/pending-approval.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import { callsOfBatch } from "../approval/proposal.ts";
import type { ChannelName } from "../channels/channel-name.ts";
import { Channel } from "../channels/channel.ts";
import { Redactor } from "../tracing/redactor.ts";
import { channelAnswerTimeoutMillis } from "./approval-message-edit.ts";

export interface ApprovalDetailsPress {
  readonly channel: ChannelName;
  readonly pressId: string;
  readonly conversationId: string;
  readonly pendingApprovalId: string;
}

export const detailsNotSentText =
  "The details could not be sent. Tap Details again to retry.";

export const detailsFilenameOf = (pendingApprovalId: string) =>
  `approval-${pendingApprovalId}.txt`;

const detailsOf = (approval: PendingApproval) => {
  if (isBatch(approval)) {
    return callsOfBatch(approval.proposal).map(
      ({ toolName, frozenInput, reviewerReason }) => ({
        tool: toolName,
        input: frozenInput,
        ...(reviewerReason === undefined
          ? {}
          : { whyThisAsks: reviewerReason }),
      })
    );
  }
  return isChoiceProposal(approval)
    ? approval.proposal.choices.map(({ name, actions }) => ({
        name,
        actions: actions.map(({ toolName, frozenInput }) => ({
          tool: toolName,
          input: frozenInput,
        })),
      }))
    : approval.frozenInput;
};

const ownerDetailsOf = (approval: PendingApproval) =>
  isBatch(approval) || isChoiceProposal(approval)
    ? null
    : approval.ownerDetails;

const detailsTextOf = (approval: PendingApproval) =>
  ownerDetailsOf(approval) ?? JSON.stringify(detailsOf(approval), null, 2);

export const showApprovalDetails = Effect.fnUntraced(
  function* showApprovalDetails(press: ApprovalDetailsPress) {
    const pendingApprovals = yield* PendingApprovals;
    const channel = yield* Channel;
    const redactor = yield* Redactor;
    const approval = yield* pendingApprovals.shownIn(
      press.channel,
      press.pendingApprovalId
    );
    yield* channel
      .answerPress({
        pressId: press.pressId,
        ...(Option.isNone(approval) ? { notice: alreadyAnsweredNotice } : {}),
      })
      .pipe(Effect.timeoutOption(channelAnswerTimeoutMillis));
    if (Option.isNone(approval)) {
      return;
    }
    const delivery = yield* channel.sendDocument({
      conversationId: press.conversationId,
      filename: detailsFilenameOf(press.pendingApprovalId),
      text: redactor.redact(detailsTextOf(approval.value)),
    });
    if (delivery._tag === "Failed") {
      yield* channel.send({
        conversationId: press.conversationId,
        text: detailsNotSentText,
      });
    }
  }
);
