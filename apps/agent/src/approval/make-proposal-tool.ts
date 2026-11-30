import { Effect } from "effect";

import { agentTool, ToolFailed } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { proposalInputSchemaOf } from "./proposal-request.ts";
import {
  maxActionsPerChoice,
  maxChoiceNameCharacters,
  maxChoicesPerProposal,
} from "./proposal.ts";

export const proposalNotRunnableMessage =
  "A Proposal does not run as a call. It waits for the Owner's tap.";

const changingToolsOf = (tools: AgentTools): AgentTools =>
  Object.fromEntries(
    Object.entries(tools).filter(([, tool]) => !tool.readsForEveryInput)
  );

export const makeProposalTool = (localTools: AgentTools) => {
  const changingTools = changingToolsOf(localTools);
  return agentTool({
    description: `Offer the Owner a next step that they did not ask for, as buttons after your reply. Use it when you see a change that would help, such as an old Open Loop to close. When the Owner asks for a change, do it with its own tool and make no Proposal. Give 1 to ${maxChoicesPerProposal} Choices. Each Choice is one button with at most ${maxActionsPerChoice} actions. Put the related changes that one decision covers, such as several old Open Loops, in one Choice. A tap runs only the actions of that Choice, in order, stops at the first one that fails or is not confirmed, and closes the other buttons. When a "no" answer helps, add one Choice with no action. Code adds no "no" button to a Proposal with two or more Choices. Nothing runs before a tap, and code writes under each button name what a tap does. When the Owner cannot undo a change, code adds Details, and with one Choice also Reject. An action is one call that changes data, of one of these tools: ${Object.keys(changingTools).join(", ")}. A call that only reads cannot be an action. Give each button its own name of at most ${maxChoiceNameCharacters} characters, and never the name of a button that code adds, such as Reject or Details. Never ask the Owner to type yes, and never say that an offered change is done.`,
    riskClass: "needsApproval",
    offeredActionTools: localTools,
    inputSchema: proposalInputSchemaOf(changingTools),
    execute: () =>
      Effect.fail(new ToolFailed({ message: proposalNotRunnableMessage })),
  });
};
