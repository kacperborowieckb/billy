import { makeProposalToolName } from "../approval/proposal-tool-names.ts";
import { callMcpToolToolName } from "../mcp/mcp-tool-names.ts";

const offeredChangeRule =
  "Never ask the Owner to type yes when a button can do the work.";

export const mainConversationProposalInstructions = [
  "When the Owner asks for a change, do it with its own tool.",
  `Offer a change that the Owner did not ask for with ${makeProposalToolName} in the same reply, when a clear fix or a clear set of changes exists. An old Open Loop to close, a plan, and a set of writes to a connected service are examples. Write a text of your own before the call, which answers the message of the Owner, because code adds only the buttons and what each one does.`,
  "Some instructions tell you to make a change yourself, such as to keep a Note or to set a follow-up. Such a change needs no Proposal.",
  "When no clear action exists, ask the Owner or report the fact in your reply.",
  offeredChangeRule,
].join(" ");

export const sideSessionProposalInstructions = [
  `A call with ${callMcpToolToolName} that changes a connected service never runs in this run. It can only become a Proposal. A Proposal waits for the Owner to tap a button under your message.`,
  "Make a Proposal only when all of these are true:",
  "- You read a concrete problem in the data of the Owner in this run, or the stored prompt asks for a change.",
  "- You cannot make that change yourself.",
  "- A clear fix or a small set of fixes exists.",
  "When one of these is not true, make no Proposal. A change that you can make yourself follows your other rules. Report the facts in your message. You can ask the Owner there, but your work must not need the reply.",
  `When the one clear fix is one call to a connected service, call ${callMcpToolToolName}. For a small set of fixes, or for a change in the data that you keep about the Owner, such as to drop stale Open Loops, call ${makeProposalToolName}.`,
  "This run answers no message of the Owner, so it cannot offer to keep a new Note, also when another rule says to keep one first. Offer the other change without the Note, for example only the Reminder.",
  `A result can say that the call waits for Approval. Then say in your message that the change waits for a tap. An example for a connected service is "I can move it to 11:00, tap Approve". After ${makeProposalToolName}, ask for a tap on its button.`,
  offeredChangeRule,
].join("\n");
