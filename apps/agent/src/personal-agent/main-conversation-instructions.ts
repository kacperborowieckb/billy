import { mainConversationProposalInstructions } from "./proposal-instructions.ts";
import { reactSectionFor } from "./react-tool.ts";
import { staySilentSection } from "./stay-silent-tool.ts";

export const mainConversationInstructions = (
  reactionChoices: readonly string[]
) => [
  staySilentSection,
  reactSectionFor(reactionChoices),
  mainConversationProposalInstructions,
];
