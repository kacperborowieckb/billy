import type { ApprovalAnswer } from "../../event.ts";

export const approvalCallbackData = (
  answer: ApprovalAnswer,
  pendingApprovalId: string
) => `${answer}:${pendingApprovalId}`;

export const detailsCallbackData = (pendingApprovalId: string) =>
  `details:${pendingApprovalId}`;

export const choiceCallbackData = (choice: number, pendingApprovalId: string) =>
  `choose${choice}:${pendingApprovalId}`;

export const declineCallbackData = (pendingApprovalId: string) =>
  `decline:${pendingApprovalId}`;
