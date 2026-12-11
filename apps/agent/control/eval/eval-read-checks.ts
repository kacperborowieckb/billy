import { Schema } from "effect";

import { NonEmptyString } from "../../eval/eval-contract.ts";
import { scriptReadStatuses } from "../../src/model-gateway/script-read.ts";
import {
  Count,
  owner,
  toolCallBounds,
  toolCallBoundsLabel,
} from "./check-fields.ts";
import type { CheckOutcome } from "./check-outcome.ts";
import type { RunObservation } from "./run-observation.ts";
import { listed } from "./wording.ts";

export const McpCallsCheckSchema = Schema.Struct({
  check: Schema.Literal("mcp_calls"),
  ...owner,
  tool: NonEmptyString,
  min: Schema.optionalKey(Count),
  max: Schema.optionalKey(Count),
});

export const ScriptReadsCheckSchema = Schema.Struct({
  check: Schema.Literal("script_reads"),
  ...owner,
  tool: NonEmptyString,
  status: Schema.Literals(scriptReadStatuses),
  min: Schema.optionalKey(Count),
  max: Schema.optionalKey(Count),
});

export type ReadCheck =
  | typeof McpCallsCheckSchema.Type
  | typeof ScriptReadsCheckSchema.Type;

export const isReadCheck = <Check extends { readonly check: string }>(
  check: Check
): check is Extract<Check, ReadCheck> =>
  check.check === "mcp_calls" || check.check === "script_reads";

const mcpCallsOutcome = (
  check: typeof McpCallsCheckSchema.Type,
  observation: RunObservation
): CheckOutcome => {
  const count = observation.mcpCalls.filter(
    ({ tool, status }) => tool === check.tool && status === "done"
  ).length;
  const { min, max } = toolCallBounds(check);
  return {
    label: `mcp_calls: ${check.tool} ran ${toolCallBoundsLabel(check)}`,
    passed: count >= min && count <= max,
    detail: listed(
      "MCP call",
      observation.mcpCalls.map(({ tool, status }) => `${tool} (${status})`)
    ),
  };
};

const scriptReadsOutcome = (
  check: typeof ScriptReadsCheckSchema.Type,
  observation: RunObservation
): CheckOutcome => {
  const count = observation.scriptReads.filter(
    ({ tool, status }) => tool === check.tool && status === check.status
  ).length;
  const { min, max } = toolCallBounds(check);
  return {
    label: `script_reads: ${check.tool} gave ${check.status} ${toolCallBoundsLabel(check)}`,
    passed: count >= min && count <= max,
    detail: listed(
      "Script read",
      observation.scriptReads.map(
        ({ tool, destination, status }) =>
          `${tool} to ${destination ?? "no destination"} (${status})`
      )
    ),
  };
};

export const evaluateReadCheck = (
  check: ReadCheck,
  observation: RunObservation
): CheckOutcome =>
  check.check === "mcp_calls"
    ? mcpCallsOutcome(check, observation)
    : scriptReadsOutcome(check, observation);
