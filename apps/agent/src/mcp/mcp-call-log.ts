import { Effect } from "effect";

import { runLogged } from "../tracing/worker-logs.ts";
import { failureReasonOf, logMcpFailure } from "./mcp-failure.ts";
import type { McpCallOutcome, McpCallRequest } from "./mcp-hub-contract.ts";
import { loggedToolNameOf } from "./mcp-logged-name.ts";

const outcomeNameOf = (outcome: McpCallOutcome) => {
  switch (outcome._tag) {
    case "Failed": {
      return outcome.reason;
    }
    case "InputRequired": {
      return "input_required";
    }
    default: {
      return outcome.isError ? "service_error" : "result";
    }
  }
};

export interface LoggedMcpCall {
  readonly request: McpCallRequest;
  readonly outcome: McpCallOutcome;
  readonly durationMillis: number;
  readonly isRetry: boolean;
}

export const logMcpCall = ({
  request: { catalogId, tool },
  outcome,
  durationMillis,
  isRetry,
}: LoggedMcpCall) =>
  runLogged(
    Effect.logInfo("MCP call").pipe(
      Effect.annotateLogs({
        catalogId,
        tool: loggedToolNameOf(tool),
        outcome: outcomeNameOf(outcome),
        durationMillis,
        ...(isRetry ? { retry: true } : {}),
        ...(outcome._tag === "Result"
          ? { resultCharacters: outcome.text.length }
          : {}),
      })
    )
  );

export const logMcpCallError = (
  { catalogId, tool }: McpCallRequest,
  error: unknown
) =>
  logMcpFailure({
    phase: "call",
    reason: failureReasonOf(error),
    catalogId,
    tool: loggedToolNameOf(tool),
  });
