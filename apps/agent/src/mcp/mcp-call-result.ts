import type { ToolCall } from "../model-gateway/tool-call.ts";
import { markUntrustedContent } from "../notes/note.ts";
import type { McpCallStatus } from "../personal-agent/storage-values.ts";
import { truncatedNotice } from "./mcp-call-output.ts";
import type { McpCallOutput } from "./mcp-call-output.ts";
import { mcpCatalogToolOf } from "./mcp-catalog.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
import { mcpOutcomeResultOf } from "./mcp-grant-bounds.ts";
import type { McpOutcome } from "./mcp-grant-bounds.ts";
import type { McpCallOutcome } from "./mcp-hub-contract.ts";
import { resultIdsOutput } from "./mcp-result-ids.ts";
import { reconnectInstruction } from "./mcp-tool-services.ts";

export type FailedOutcome = Extract<
  McpCallOutcome,
  { readonly _tag: "Failed" }
>;

type InputRequiredOutcome = Extract<
  McpCallOutcome,
  { readonly _tag: "InputRequired" }
>;

export const definitionChangedNotice =
  "The service changed this tool after code checked the call, so the call was not made. Tell the Owner that it was not done. Do not try it again in this reply. The Owner can ask for it again.";

const failureNotices: Readonly<Record<FailedOutcome["reason"], string>> = {
  timed_out:
    "The call timed out. Tell the Owner that the service did not answer in time.",
  failed:
    "The call failed. Tell the Owner that you could not reach the service.",
  not_connected:
    "The service is not connected. Tell the Owner that it is not connected.",
  needs_sign_in: `The sign-in of the service is no longer valid. ${reconnectInstruction}`,
  insufficient_scope: `The service asked for more permission than the Owner gave, so the call was not made. ${reconnectInstruction}`,
  definition_changed: definitionChangedNotice,
  input_unsupported:
    "The service asks for input that Billy cannot show yet, so the call was not made. Tell the Owner that it was not done.",
};

export const reasonsOfCallsNotMade: ReadonlySet<FailedOutcome["reason"]> =
  new Set([
    "not_connected",
    "needs_sign_in",
    "insufficient_scope",
    "definition_changed",
    "input_unsupported",
  ]);

export const statusOf = (outcome: McpCallOutcome): McpCallStatus => {
  switch (outcome._tag) {
    case "Result": {
      return outcome.isError ? "failed" : "done";
    }
    case "InputRequired": {
      return "asks_owner";
    }
    default: {
      return outcome.reason === "timed_out" ? "timed_out" : "failed";
    }
  }
};

interface OutputSource {
  readonly entry: McpCatalogEntry;
  readonly tool: string;
  readonly outcome: Exclude<McpCallOutcome, InputRequiredOutcome>;
  readonly limit: number;
  readonly ranAs: Pick<ToolCall, "boundedRead" | "ownAccountRead">;
}

const outcomeOutputOf = ({
  entry,
  tool,
  outcome,
  limit,
}: OutputSource): McpCallOutput => {
  const status = statusOf(outcome);
  if (outcome._tag === "Failed") {
    return {
      connection: entry.displayName,
      tool,
      status,
      notice: failureNotices[outcome.reason],
      ...(reasonsOfCallsNotMade.has(outcome.reason)
        ? { notMade: true as const }
        : {}),
    };
  }
  const truncated = outcome.text.length > limit;
  return {
    connection: entry.displayName,
    tool,
    status,
    result: markUntrustedContent(
      truncated ? outcome.text.slice(0, limit) : outcome.text
    ),
    ...(truncated ? { truncated: true, notice: truncatedNotice(limit) } : {}),
    ...resultIdsOutput(mcpCatalogToolOf(entry, tool)?.resultIds, outcome.text),
  };
};

export const outputOf = (source: OutputSource): McpCallOutput => ({
  ...outcomeOutputOf(source),
  ...(source.ranAs.boundedRead ? { boundedRead: true as const } : {}),
  ...(source.ranAs.ownAccountRead ? { ownAccountRead: true as const } : {}),
});

export const unconfirmedChangeNotice =
  "The service gave no result that code can confirm, so code cannot say that this change is done. Tell the Owner that it is not confirmed. Never say that it is done.";

export interface CheckedOutput {
  readonly output: McpCallOutput;
  readonly outcome: McpCallOutcome;
  readonly declaration: McpOutcome | undefined;
  readonly needsConfirmation: boolean;
}

export const checkedOutputOf = ({
  output,
  outcome,
  declaration,
  needsConfirmation,
}: CheckedOutput): McpCallOutput =>
  !needsConfirmation ||
  output.status !== "done" ||
  outcome._tag !== "Result" ||
  mcpOutcomeResultOf(declaration, outcome) === "confirmed"
    ? output
    : { ...output, unconfirmed: true, notice: unconfirmedChangeNotice };
