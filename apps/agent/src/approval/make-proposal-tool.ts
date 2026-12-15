import { Effect } from "effect";

import {
  callMcpToolToolName,
  findMcpToolsToolName,
} from "../mcp/mcp-tool-names.ts";
import { agentTool, ToolFailed } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { captureNoteToolName } from "../notes/capture-note-tool.ts";
import { noDecidingValues } from "./deciding-values.ts";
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

export const makeProposalTool = (actionTools: AgentTools) => {
  const changingTools = changingToolsOf(actionTools);
  return agentTool({
    ability: {
      group: "Proposals",
      hint: "Offer changes that the Owner did not ask for as buttons.",
      core: true,
    },
    description: `Offer the Owner a next step as buttons after your reply. Use it when you see a change that would help, such as an old Open Loop to close. Do not use it for a change that a new message of the Owner asks for. Do that change with its own tool. Give 1 to ${maxChoicesPerProposal} Choices. Each Choice is one button with at most ${maxActionsPerChoice} actions. Put the related changes that one decision covers, such as several old Open Loops, in one Choice. A tap runs only the actions of that Choice, in order, stops at the first one that fails or is not confirmed, and closes the other buttons. When a "no" answer helps, add one Choice with no action. Code adds no "no" button to a Proposal with two or more Choices. Nothing runs before a tap, and code writes under each button name what a tap does. When the Owner cannot undo a change, code adds Details, and with one Choice also Reject. An action is one call that changes data, of one of these tools: ${Object.keys(changingTools).join(", ")}. A call that only reads cannot be an action. ${captureNoteToolName} keeps a message of the Owner, so it can be an action only in a Turn that answers one. A change in a connected service is an action of ${callMcpToolToolName}, with the same input as a direct call: get the input schema from ${findMcpToolsToolName} first. Give each button its own name of at most ${maxChoiceNameCharacters} characters, and never the name of a button that code adds, such as Reject or Details. Never ask the Owner to type yes, and never say that an offered change is done.`,
    callClass: "AlwaysAsk",
    offeredActionTools: actionTools,
    decidingValues: noDecidingValues,
    inputSchema: proposalInputSchemaOf(changingTools),
    execute: () =>
      Effect.fail(new ToolFailed({ message: proposalNotRunnableMessage })),
  });
};
