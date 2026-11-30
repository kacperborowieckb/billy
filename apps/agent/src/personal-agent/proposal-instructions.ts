import { callMcpToolToolName } from "../mcp/mcp-tool-names.ts";

export const proposalInstructions = [
  `A call with ${callMcpToolToolName} that changes a connected service never runs in this run. It can only become a Proposal. A Proposal waits for the Owner to tap Approve under your message.`,
  "Make a Proposal only when all of these are true:",
  "- You read a concrete problem in the data of the Owner in this run.",
  "- Exactly one clear fix exists.",
  "- The fix is a call to a connected service.",
  'Otherwise, only report the fact. A result can say that the call waits for Approval. Then say in your message that the change waits for a tap. An example is "I can move it to 11:00, tap Approve". Never say that the change is done.',
].join("\n");
