import type { Channel } from "../channels/channel.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { withoutEndOnboardingUnlessOpen } from "../onboarding/end-onboarding-tool.ts";
import {
  connectPhoneInstructionsFor,
  withoutConnectPhoneUnlessShown,
} from "../pairing/connect-phone-tool.ts";
import { mainConversationInstructions } from "./main-conversation-instructions.ts";

export interface ReplyToolSettings {
  readonly tools: AgentTools;
  readonly shapeOwnerTools: (tools: AgentTools) => AgentTools;
}

export const unshapedTools = (tools: AgentTools) => tools;

export type ReplyChannel = Pick<
  Channel["Service"],
  "reactionChoices" | "showsOwnerProofLinks"
>;

interface ReplyState extends Pick<ReplyChannel, "showsOwnerProofLinks"> {
  readonly onboardingIsOpen: boolean;
}

export const replyToolsOf = (
  { tools, shapeOwnerTools }: ReplyToolSettings,
  toolsOfFacts: AgentTools,
  { showsOwnerProofLinks, onboardingIsOpen }: ReplyState
) =>
  shapeOwnerTools({
    ...tools,
    ...withoutEndOnboardingUnlessOpen(
      withoutConnectPhoneUnlessShown(toolsOfFacts, showsOwnerProofLinks),
      onboardingIsOpen
    ),
  });

export const replyInstructionsOf = ({
  reactionChoices,
  showsOwnerProofLinks,
}: ReplyChannel) => [
  ...mainConversationInstructions(reactionChoices),
  ...connectPhoneInstructionsFor(showsOwnerProofLinks),
];
