import { chatPageOfferRule } from "./answer-form-rule.ts";
import { mainConversationProposalInstructions } from "./proposal-instructions.ts";
import { reactSectionFor } from "./react-tool.ts";
import { staySilentSection } from "./stay-silent-tool.ts";

export const watchFollowUpInstructions =
  "A watch of the Owner speaks for itself: when it finds a match, it sends its own message with the follow-up that the Owner asked it for. When the Owner sends or logs something that one of their watches looks for, do not offer, draft, or do that follow-up in your reply, unless the message itself asks you for it.";

export const mainConversationInstructions = (
  reactionChoices: readonly string[]
) => [
  staySilentSection,
  reactSectionFor(reactionChoices),
  mainConversationProposalInstructions,
  chatPageOfferRule,
  watchFollowUpInstructions,
];
