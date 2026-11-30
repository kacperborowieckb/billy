import { makeProposalToolName } from "../approval/proposal-tool-names.ts";
import { callMcpToolToolName } from "../mcp/mcp-tool-names.ts";

const offeredChangeRule =
  "Never ask the Owner to type yes when a button can do the work. Never say that an offered change is done.";

export const chatProposalInstructions = [
  "When the Owner asks for a change, do it with its own tool.",
  `When you see a change that the Owner did not ask for, and a clear fix or a small set of fixes exists, call ${makeProposalToolName}. A change that these instructions tell you to make yourself, such as to keep a Note or to set a follow-up, needs no Proposal.`,
  "When no clear action exists, ask the Owner or report the fact in your reply.",
  offeredChangeRule,
].join(" ");

export const runProposalInstructions = [
  `A call with ${callMcpToolToolName} that changes a connected service never runs in this run. It can only become a Proposal. A Proposal waits for the Owner to tap a button under your message.`,
  "Make a Proposal only when all of these are true:",
  "- You read a concrete problem in the data of the Owner in this run, or the stored prompt asks for a change that you cannot make yourself.",
  "- A clear fix or a small set of fixes exists.",
  "When one of these is not true, make no Proposal: report the fact in your message, or ask the Owner there.",
  `When the one clear fix is one call to a connected service, call ${callMcpToolToolName}. For a small set of fixes, or for a change in the data that you keep about the Owner, such as to drop stale Open Loops, call ${makeProposalToolName}.`,
  `A result can say that the call waits for Approval. Then say in your message that the change waits for a tap. An example for a connected service is "I can move it to 11:00, tap Approve". After ${makeProposalToolName}, ask for a tap on its button.`,
  offeredChangeRule,
].join("\n");
