import {
  batchButtonLabels,
  codeButtonLabels,
} from "../../approval/code-button-labels.ts";
import type { ApprovalRequest, ShownApproval } from "../channel.ts";
import {
  approvalCallbackData,
  detailsCallbackData,
} from "./approval-callback-data.ts";
import type { ApprovalBlock, InlineKeyboard } from "./approval-keyboard.ts";

const batchHeader = "These wait for your Approval:";

const batchRowsOf = (pendingApprovalId: string): InlineKeyboard => [
  [
    {
      text: batchButtonLabels.approveAll,
      callback_data: approvalCallbackData("approve", pendingApprovalId),
    },
    {
      text: batchButtonLabels.rejectAll,
      callback_data: approvalCallbackData("reject", pendingApprovalId),
    },
    {
      text: codeButtonLabels.details,
      callback_data: detailsCallbackData(pendingApprovalId),
    },
  ],
];

export const batchBlockOf = (approval: ApprovalRequest): ApprovalBlock => ({
  text: [batchHeader, approval.summary].join("\n"),
  keyboard: batchRowsOf(approval.pendingApprovalId),
  pendingApprovalIds: [approval.pendingApprovalId],
});

export const editedBatchBlockOf = (approval: ShownApproval): ApprovalBlock => ({
  text:
    approval.status === undefined
      ? [batchHeader, approval.summary].join("\n")
      : `${approval.summary}\n${approval.status}`,
  keyboard:
    approval.status === undefined
      ? batchRowsOf(approval.pendingApprovalId)
      : [],
  pendingApprovalIds: [approval.pendingApprovalId],
});
