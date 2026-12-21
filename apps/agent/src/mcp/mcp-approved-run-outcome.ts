import type { ApprovalRunOutcome } from "../approval/approval-answering.ts";
import type { McpCallOutput } from "./mcp-call-output.ts";

const serviceReportedErrorReason = "The service reported an error";
const callNotSentReason = "The call was not sent";

const errorTextOf = ({ notice }: McpCallOutput, result: string) =>
  notice === undefined ? result : `${result}\n${notice}`;

export const approvedRunOutcomeOf = (
  output: McpCallOutput
): ApprovalRunOutcome => {
  if (output.status === "done") {
    if (output.unconfirmed === true) {
      return { result: "unconfirmed" };
    }
    return { result: "executed", output };
  }
  if (
    output.status === "asks_owner" &&
    output.pendingApprovalId !== undefined
  ) {
    return { result: "asked", output };
  }
  if (output.status !== "failed") {
    return { result: "unconfirmed" };
  }
  if (output.notSent === true) {
    return {
      result: "failed",
      reason: callNotSentReason,
      detailForModel: errorTextOf(output, "The call was not made."),
    };
  }
  return output.result === undefined
    ? { result: "unconfirmed" }
    : {
        result: "failed",
        reason: serviceReportedErrorReason,
        detailForModel: errorTextOf(output, output.result),
      };
};
