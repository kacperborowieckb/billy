import { lineSelectionTextOf } from "../../approval/line-selection.ts";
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

export const pickCallbackData = (
  lineSelection: number,
  pendingApprovalId: string
) => `pick:${lineSelectionTextOf(lineSelection)}:${pendingApprovalId}`;

export const runCallbackData = (
  lineSelection: number,
  pendingApprovalId: string
) => `run${lineSelectionTextOf(lineSelection)}:${pendingApprovalId}`;

export const backCallbackData = (pendingApprovalId: string) =>
  `back:${pendingApprovalId}`;
