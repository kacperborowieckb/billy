import { Effect } from "effect";

import { agentTool, ToolFailed } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { proposalInputSchemaOf } from "./proposal-request.ts";
import { maxChoiceNameCharacters } from "./proposal.ts";

export const proposalNotRunnableMessage =
  "A Proposal does not run as a call. It waits for the Owner's tap.";

export const makeProposalTool = (actionTools: AgentTools) =>
  agentTool({
    description: `Offer the Owner a next step that they did not ask for, as a button after your reply. Use it when you see a change that would help, such as an old Open Loop to close. When the Owner asks for a change, do it with its own tool and make no Proposal. Nothing runs before the Owner taps the button, and code writes next to the button what a tap does. Give exactly one Choice with exactly one action. Now only ${Object.keys(actionTools).join(", ")} can be an action. Name the button in at most ${maxChoiceNameCharacters} characters. Never ask the Owner to type yes, and never say that an offered change is done.`,
    riskClass: "needsApproval",
    offeredActionTools: actionTools,
    inputSchema: proposalInputSchemaOf(actionTools),
    execute: () =>
      Effect.fail(new ToolFailed({ message: proposalNotRunnableMessage })),
  });
