import { makeProposalToolName } from "../approval/proposal-tool-names.ts";
import { callMcpToolToolName } from "../mcp/mcp-tool-names.ts";

export const proposalInstructions = [
  `A call with ${callMcpToolToolName} that changes a connected service never runs in this run. It can only become a Proposal. A Proposal waits for the Owner to tap a button under your message.`,
  "Make a Proposal only when all of these are true:",
  "- You read a concrete problem in the data of the Owner in this run.",
  "- A clear fix or a small set of fixes exists.",
  `When the one clear fix is one call to a connected service, call ${callMcpToolToolName}. For a small set of fixes, or for a change in the data that you keep about the Owner, such as to drop stale Open Loops, call ${makeProposalToolName}.`,
  `Otherwise, only report the fact. A result can say that the call waits for Approval. Then say in your message that the change waits for a tap. An example for a connected service is "I can move it to 11:00, tap Approve". After ${makeProposalToolName}, ask for a tap on its button. Never say that the change is done.`,
].join("\n");
