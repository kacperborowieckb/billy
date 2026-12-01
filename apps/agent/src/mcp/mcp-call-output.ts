import { Schema } from "effect";

import { mcpCallStatuses } from "../personal-agent/storage-values.ts";

export const McpCallOutputSchema = Schema.Struct({
  connection: Schema.String,
  tool: Schema.String,
  status: Schema.Literals(mcpCallStatuses),
  result: Schema.optionalKey(Schema.String),
  truncated: Schema.optionalKey(Schema.Literal(true)),
  notice: Schema.optionalKey(Schema.String),
  notMade: Schema.optionalKey(Schema.Literal(true)),
  pendingApprovalId: Schema.optionalKey(Schema.String),
  resultCount: Schema.optionalKey(Schema.Int),
  omittedIds: Schema.optionalKey(Schema.Int),
  resultIds: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        position: Schema.Int,
        id: Schema.Union([Schema.String, Schema.Number]),
      })
    )
  ),
});

export type McpCallOutput = typeof McpCallOutputSchema.Type;

const isMcpCallOutput = Schema.is(McpCallOutputSchema);

export const reportsMcpCallNotRun = (output: unknown) => {
  if (!isMcpCallOutput(output)) {
    return false;
  }
  if (output.status === "asks_owner") {
    return output.pendingApprovalId === undefined;
  }
  return (
    output.status === "failed" &&
    (output.notMade === true || output.result !== undefined)
  );
};

export const truncatedNotice = (limit: number) =>
  `[truncated: the result was cut at ${limit} characters]`;
