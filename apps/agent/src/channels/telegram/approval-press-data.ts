import { lineSelectionOfText } from "../../approval/line-selection.ts";
import type { ApprovalAnswer } from "../../event.ts";

const callbackDataPattern =
  /^(?<answer>approve|always|reject|decline|choose(?<choice>\d)|run(?<selection>[0-9a-f]{1,3})):(?<id>[A-Za-z0-9_-]{12})$/u;

const detailsPattern = /^details:(?<id>[A-Za-z0-9_-]{12})$/u;

const lineSelectionPattern =
  /^(?:pick:(?<selection>[0-9a-f]{1,3})|back):(?<id>[A-Za-z0-9_-]{12})$/u;

export interface LineSelectionPressData {
  readonly pendingApprovalId: string;
  readonly lineSelection?: number;
}

export const lineSelectionPressDataOf = (
  data: string
): LineSelectionPressData | undefined => {
  const groups = lineSelectionPattern.exec(data)?.groups;
  const pendingApprovalId = groups?.["id"];
  if (pendingApprovalId === undefined) {
    return undefined;
  }
  const selection = groups?.["selection"];
  return selection === undefined
    ? { pendingApprovalId }
    : { pendingApprovalId, lineSelection: lineSelectionOfText(selection) };
};

export const detailsPressDataOf = (data: string) =>
  detailsPattern.exec(data)?.groups?.["id"];

export interface ApprovalPressData {
  readonly answer: ApprovalAnswer;
  readonly pendingApprovalId: string;
  readonly choice?: number;
  readonly lineSelection?: number;
}

const answerOfPress = (answer: string): ApprovalAnswer | undefined => {
  switch (answer) {
    case "approve":
    case "always":
    case "reject":
    case "decline": {
      return answer;
    }
    default: {
      if (answer.startsWith("run")) {
        return "approve";
      }
      return answer.startsWith("choose") ? "choose" : undefined;
    }
  }
};

export const approvalPressDataOf = (
  data: string
): ApprovalPressData | undefined => {
  const groups = callbackDataPattern.exec(data)?.groups;
  const answer =
    groups?.["answer"] === undefined
      ? undefined
      : answerOfPress(groups["answer"]);
  const pendingApprovalId = groups?.["id"];
  if (answer === undefined || pendingApprovalId === undefined) {
    return undefined;
  }
  const choice = groups?.["choice"];
  const selection = groups?.["selection"];
  return {
    answer,
    pendingApprovalId,
    ...(choice === undefined ? {} : { choice: Number(choice) }),
    ...(selection === undefined
      ? {}
      : { lineSelection: lineSelectionOfText(selection) }),
  };
};
