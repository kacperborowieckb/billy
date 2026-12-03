import type { ServerQuestion } from "../mcp/mcp-server-question.ts";
import { isBatch, isChoiceProposal } from "./pending-approval.ts";
import type { OpenedApproval } from "./pending-approval.ts";
import { makeProposalToolName } from "./proposal-tool-names.ts";
import { toolNamesOfOffer } from "./proposal.ts";

export const journalFieldsOf = ({
  catalogId,
  tool,
  form,
}: Pick<ServerQuestion, "catalogId" | "tool" | "form">) => ({
  catalogId,
  tool,
  field: form.field,
});

export const batchToolName = "batch";

export const openedRecordFieldsOf = (opened: OpenedApproval) => {
  if (isBatch(opened)) {
    return {
      toolName: batchToolName,
      batch: { toolNames: toolNamesOfOffer(opened.proposal) },
    };
  }
  if (isChoiceProposal(opened)) {
    return {
      toolName: makeProposalToolName,
      proposal: {
        choices: opened.proposal.choices.map(({ actions }) => ({
          toolNames: actions.map(({ toolName }) => toolName),
        })),
      },
    };
  }
  return {
    toolName: opened.toolName,
    ...(opened.serverQuestion === null
      ? {}
      : { serverQuestion: journalFieldsOf(opened.serverQuestion) }),
  };
};
