import { Effect } from "effect";

import { isOfFirstLook } from "../approval/approval-origin.ts";
import { openApprovals } from "../approval/open-approvals.ts";
import {
  approvalLineOf,
  isBatch,
  isChoiceProposal,
  isProposal,
} from "../approval/pending-approval.ts";
import type { PendingApproval } from "../approval/pending-approval.ts";
import { withdrawProposalToolName } from "../approval/proposal-tool-names.ts";
import { isWithdrawable } from "../approval/proposal-withdrawal.ts";
import { batchIdentitiesOf } from "../approval/proposal.ts";
import { messageBackgroundJobToolName } from "../background-job/message-background-job-tool-name.ts";
import { stopBackgroundJobToolName } from "../background-job/stop-background-job-tool-name.ts";
import { isFormCard, jobOfFormCard } from "../form-send/form-approvals.ts";
import { holdsUntrustedContent, markUntrustedContent } from "../notes/note.ts";
import { storedCallNameOf } from "../settings/settings-names.ts";
import { openProposalsRule } from "./open-proposals-rule.ts";

const proposalSourceLabel = "your Proposal";

const batchSourceLabel = "a Batch of calls";

const formCardLabel = "Form Card of the Background Job";

const sourceOf = (approval: PendingApproval) => {
  const formJobId = jobOfFormCard(approval);
  if (formJobId !== undefined) {
    return `${formCardLabel} ${formJobId}`;
  }
  if (isBatch(approval)) {
    return batchSourceLabel;
  }
  if (isChoiceProposal(approval)) {
    return proposalSourceLabel;
  }
  if (approval.kind === "server_question") {
    return `${approval.toolName}, a question of the service`;
  }
  const callName = storedCallNameOf(approval);
  return isProposal(approval)
    ? `${proposalSourceLabel}, ${callName}`
    : callName;
};

const firstLookProposalLine = "its text is only on the card";

const openApprovalLine = (approval: PendingApproval) => {
  if (isOfFirstLook(approval)) {
    return `- ${approval.pendingApprovalId} (${proposalSourceLabel} after the first look at a service): ${firstLookProposalLine}`;
  }
  if (isBatch(approval) && approval.trustLevel === "untrusted") {
    return `- ${approval.pendingApprovalId} (${sourceOf(approval)}): ${batchIdentitiesOf(approval.pendingApprovalId, approval.proposal)}`;
  }
  const line = approvalLineOf(approval);
  return `- ${approval.pendingApprovalId} (${sourceOf(approval)}): ${approval.trustLevel === "untrusted" ? markUntrustedContent(line) : line}`;
};

export const proposalWithdrawalRule = `A line with "${proposalSourceLabel}" is a change that you offered, and a line with "${batchSourceLabel}" is a set of calls that you drafted. A text message never runs either one. For such a line, tell the Owner to tap only when their message is a bare yes that names no change. When the Owner asks in words for that change, for a part of it (such as "skip lunch"), or for a different change in its place, also in a message that starts with yes, that is a request of the Owner and not a second draft: do not tell them to tap, do what they asked with your own tools, and then call ${withdrawProposalToolName} with the id of the line as pendingApprovalId, so that its buttons close. You cannot withdraw any other line.`;

export const formCardRule = `A line with "${formCardLabel}" is a form that a job prepared. Only a tap on its button sends it, and no text message ever does. When the message of the Owner is a bare yes, tell them to tap. When they want something else about it, such as another time, day, place, or number of people, also in a message that starts with yes, call ${messageBackgroundJobToolName} with the job id of that line: code closes the card, and the job makes a new one. When they do not want it any more, call ${stopBackgroundJobToolName} with that job id. A reply to a card is about the job of that card. When the words fit the work of more than one job and no reply shows which one, call no tool and ask which one they mean, naming each in plain words. When they answer, call the tool with withMessageBefore true, because their answer alone does not say what to change.`;

const quotesOwnMarker = (approval: PendingApproval) =>
  approval.trustLevel === "owner" &&
  holdsUntrustedContent(openApprovalLine(approval));

const sectionOf = (
  listed: readonly PendingApproval[],
  rules: readonly string[]
) => {
  const situation =
    listed.length === 0
      ? []
      : [[...rules, ...listed.map(openApprovalLine)].join("\n")];
  const listedWithText = listed.filter((approval) => !isOfFirstLook(approval));
  return {
    situation,
    carriedSituation: listed.some(quotesOwnMarker) ? [] : situation,
    listsFileTextPendingApproval: listedWithText.some(
      ({ fromFileText }) => fromFileText
    ),
    listsUntrustedPendingApproval: listedWithText.some(
      ({ trustLevel }) => trustLevel === "untrusted"
    ),
  };
};

export const openApprovalsSection = Effect.gen(
  function* openApprovalsSectionEffect() {
    const open = yield* openApprovals;
    return sectionOf(open, [
      "These Approvals wait for the Owner. Each one has buttons in the chat. Do not draft the same change again. The Owner answers only with the buttons: a typed yes or no does not answer an Approval. When the Owner types yes, say that they must tap the button.",
      ...(open.some(isWithdrawable) ? [proposalWithdrawalRule] : []),
      ...(open.some(isFormCard) ? [formCardRule] : []),
    ]);
  }
);

const openProposals = openApprovals.pipe(
  Effect.map((open) => open.filter(isProposal))
);

const holdsNoOutsideText = (approval: PendingApproval) =>
  approval.trustLevel === "owner" &&
  !approval.fromFileText &&
  !quotesOwnMarker(approval);

export const openProposalsSection = openProposals.pipe(
  Effect.map((open) => sectionOf(open, [openProposalsRule]))
);

export const openProposalsWithoutOutsideTextSection = openProposals.pipe(
  Effect.map((open) =>
    sectionOf(open.filter(holdsNoOutsideText), [openProposalsRule])
  )
);
