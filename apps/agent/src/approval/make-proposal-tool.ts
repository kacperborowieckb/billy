import { Effect } from "effect";

import {
  callMcpToolToolName,
  findMcpToolsToolName,
} from "../mcp/mcp-tool-names.ts";
import { agentTool, ToolFailed } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { withSomeOperations } from "../model-gateway/joined-tool.ts";
import { notesWith } from "../notes/notes-tool-names.ts";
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
    Object.entries(tools).flatMap(([name, tool]) => {
      const changing = withSomeOperations(tool, (operation) =>
        operation.readsForEveryInput ? undefined : operation
      );
      return changing === undefined ? [] : [[name, changing]];
    })
  );

export const makeProposalTool = (actionTools: AgentTools) => {
  const changingTools = changingToolsOf(actionTools);
  return agentTool({
    ability: {
      group: "Proposals",
      hint: "Offer changes that the Owner did not ask for as buttons.",
      core: true,
    },
    description: `Offer the Owner a next step as buttons after your reply. Give 1 to ${maxChoicesPerProposal} Choices. Each Choice is one button with at most ${maxActionsPerChoice} actions. Put the related changes that one decision covers, such as several old Open Loops, in one Choice. When a "no" answer helps, add one Choice with no action. Code adds no "no" button to a Proposal with two or more Choices. Code writes under each button name what a tap does. When the Owner cannot undo a change, code adds Details, and with one Choice also Reject. A change in a connected service never counts as one that the Owner can undo. An action is one call that changes data, of one of these tools: ${Object.keys(changingTools).join(", ")}. A call that only reads cannot be an action. ${notesWith("add")} keeps a message of the Owner, so it can be an action only in a Turn that answers one. A change in a connected service is an action of ${callMcpToolToolName}, with the same input as a direct call: get the input schema from ${findMcpToolsToolName} first. Give each button its own name of at most ${maxChoiceNameCharacters} characters, and never the name of a button that code adds, such as Reject or Details.`,
    callClass: "AlwaysAsk",
    offeredActionTools: actionTools,
    decidingValues: noDecidingValues,
    inputSchema: proposalInputSchemaOf(changingTools),
    execute: () =>
      Effect.fail(new ToolFailed({ message: proposalNotRunnableMessage })),
  });
};
