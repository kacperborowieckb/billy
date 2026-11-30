import { chatProposalInstructions } from "./proposal-instructions.ts";
import { reactSectionFor } from "./react-tool.ts";
import { staySilentSection } from "./stay-silent-tool.ts";

export const chatTurnInstructions = (reactionChoices: readonly string[]) => [
  staySilentSection,
  reactSectionFor(reactionChoices),
  chatProposalInstructions,
];
