import {
  approvalUnavailableRefusal,
  operatorSecretRefusal,
  pendingApprovalIdOfOutput,
  summaryTooLongRefusal,
} from "../approval/draft-approval.ts";
import { blockedCallReason } from "../approval/tool-gate.ts";
import {
  manyConnectionsHaveToolText,
  noConnectionHasToolText,
} from "../mcp/mcp-call-connection.ts";
import { definitionChangedNotice } from "../mcp/mcp-call-result.ts";
import {
  serverQuestionSecretReason,
  tooManyServerQuestionsReason,
  unsupportedInputReason,
} from "../mcp/mcp-server-question-call.ts";
import { frozenInputMismatchMessage } from "../model-gateway/agent-tool.ts";
import type { ModelToolCall } from "../model-gateway/model-step.ts";
import {
  untrustedContentClosing,
  untrustedContentOpening,
} from "../notes/note.ts";
import {
  pageReadBlockedMessage,
  pageReadFailedMessage,
} from "../page-read/read-page-tool.ts";
import { webSearchFailedMessage } from "../web-search/search-web-tool.ts";
import {
  gateFailureCodes,
  localChangeFailureCodes,
} from "./change-failure-codes.ts";

const failureCodes = [
  ["invalid_tool_input", "Invalid input for tool"],
  ...gateFailureCodes,
  ["definition_changed", definitionChangedNotice],
  ["web_search_failed", webSearchFailedMessage],
  ["page_read_failed", pageReadFailedMessage],
  ["page_read_failed", pageReadBlockedMessage],
  ["arguments_do_not_match_schema", "do not match the input schema"],
  [
    "argument_missing_for_command",
    "so the call was refused. Fix the arguments",
  ],
  ["no_such_mcp_tool", "has no tool named"],
  ["no_such_connection", "There is no MCP Connection with the id"],
  ["not_set_up", "is not set up on this Instance"],
  ["already_connected", "is already connected"],
  ["not_connected", "is not connected"],
  ["needs_sign_in", "no longer valid"],
  ["needs_sign_in", "in need of a new sign-in"],
  ["waiting_for_sign_in", "waiting for the Owner to sign in"],
  ["connection_not_working", "is not working"],
  ["insufficient_scope", "asked for more permission than the Owner gave"],
  ["timed_out", "timed out"],
  ["service_unreachable", "could not reach the service"],
  ["input_unsupported", "asks for input that Billy cannot show"],
  ["input_unsupported", unsupportedInputReason],
  ["too_many_server_questions", tooManyServerQuestionsReason],
  ["operator_secret", serverQuestionSecretReason],
  ["blocked", blockedCallReason],
  ["approval_unavailable", approvalUnavailableRefusal],
  ["operator_secret", operatorSecretRefusal],
  ["too_long_for_approval", summaryTooLongRefusal],
  ["frozen_input_mismatch", frozenInputMismatchMessage],
  [
    "disconnect_unconfirmed",
    "did not finish. Tell the Owner that it is not confirmed",
  ],
  ["too_many_matches", "More tools match"],
  ["unknown_arguments", "has no argument named"],
  ["no_ready_connection", "No MCP Connection is ready"],
  ["no_connection_has_tool", noConnectionHasToolText],
  ["many_connections_have_tool", manyConnectionsHaveToolText],
  ...localChangeFailureCodes,
] as const;

export type TraceFailureCode =
  | (typeof failureCodes)[number][0]
  | "service_error"
  | "other";

const escapedPattern = (text: string) =>
  text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);

const untrustedBlockPattern = new RegExp(
  `${escapedPattern(untrustedContentOpening)}[\\s\\S]*?(?:${escapedPattern(untrustedContentClosing)}|$)`,
  "gu"
);

export const traceFailureCodeOf = (text: string): TraceFailureCode => {
  const codeText = text.replaceAll(untrustedBlockPattern, "");
  const code = failureCodes.find(([, fragment]) =>
    codeText.includes(fragment)
  )?.[0];
  if (code !== undefined) {
    return code;
  }
  return codeText === text ? "other" : "service_error";
};

export const hadInvalidInput = ({
  failed,
  output,
}: Pick<ModelToolCall, "failed" | "output">) =>
  failed && traceFailureCodeOf(output) === "invalid_tool_input";

export const waitsForApproval = (output: string) =>
  pendingApprovalIdOfOutput(output) !== undefined;
