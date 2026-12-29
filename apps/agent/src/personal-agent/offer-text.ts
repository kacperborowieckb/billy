import type { ModelMessage } from "ai";

import type { DraftApproval } from "../approval/pending-approvals.ts";
import { makeProposalToolName } from "../approval/proposal-tool-names.ts";
import type { ModelReply } from "../model-gateway/model-gateway.ts";
import type { ModelStep } from "../model-gateway/model-step.ts";
import { offerVoicesToolName } from "../onboarding/offer-voices-tool-name.ts";
import { withoutCodeStatuses } from "./code-status-text.ts";
import { holdsOnlyStubs } from "./stub-reply.ts";

const offerToolNames: ReadonlySet<string> = new Set([
  makeProposalToolName,
  offerVoicesToolName,
]);

interface ReplyOfTurn {
  readonly reply: ModelReply;
  readonly steps: readonly ModelStep[];
}

const textOfMessage = (message: ModelMessage) => {
  if (message.role !== "assistant") {
    return "";
  }
  return typeof message.content === "string"
    ? message.content
    : message.content
        .map((part) => (part.type === "text" ? part.text : ""))
        .join("");
};

const textOfStep = (step: ModelStep) =>
  withoutCodeStatuses(step.responseMessages.map(textOfMessage).join("")).trim();

const offersWithText = (step: ModelStep) => {
  const text = textOfStep(step);
  return (
    step.toolCalls.some(({ name }) => offerToolNames.has(name)) &&
    text.length > 0 &&
    !holdsOnlyStubs(text)
  );
};

const withoutText = (message: ModelMessage): ModelMessage =>
  message.role === "assistant" && typeof message.content !== "string"
    ? {
        ...message,
        content: message.content.filter((part) => part.type !== "text"),
      }
    : message;

export const withTextOfOffer = (
  { reply, steps }: ReplyOfTurn,
  drafts: readonly DraftApproval[]
): ReplyOfTurn => {
  const offer = steps.findLast(offersWithText);
  if (
    reply.text.trim().length > 0 ||
    drafts.length === 0 ||
    offer === undefined
  ) {
    return { reply, steps };
  }
  return {
    reply: { ...reply, text: textOfStep(offer) },
    steps: steps.map((step) =>
      step === offer
        ? {
            ...step,
            responseMessages: step.responseMessages.map(withoutText),
            messagesAsSent: step.responseMessages,
          }
        : step
    ),
  };
};
