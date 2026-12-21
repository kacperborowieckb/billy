import { Schema } from "effect";

import { mcpCallStatuses } from "../personal-agent/storage-values.ts";
import type { ChangeResult } from "../receipt/tool-change.ts";

export const McpCallOutputSchema = Schema.Struct({
  connection: Schema.String,
  tool: Schema.String,
  status: Schema.Literals([...mcpCallStatuses, "queued"]),
  result: Schema.optionalKey(Schema.String),
  truncated: Schema.optionalKey(Schema.Literal(true)),
  notice: Schema.optionalKey(Schema.String),
  notMade: Schema.optionalKey(Schema.Literal(true)),
  notSent: Schema.optionalKey(Schema.Literal(true)),
  pendingApprovalId: Schema.optionalKey(Schema.String),
  boundedRead: Schema.optionalKey(Schema.Literal(true)),
  ownAccountRead: Schema.optionalKey(Schema.Literal(true)),
  unconfirmed: Schema.optionalKey(Schema.Literal(true)),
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

export const addsNoSource = (output: unknown) =>
  isMcpCallOutput(output) &&
  (output.boundedRead === true || output.ownAccountRead === true);

export const mcpChangeResultOf = (output: unknown): ChangeResult => {
  if (!isMcpCallOutput(output)) {
    return "unconfirmed";
  }
  switch (output.status) {
    case "done": {
      return output.unconfirmed === true ? "unconfirmed" : "ran";
    }
    case "queued": {
      return "queued";
    }
    case "asks_owner": {
      return output.pendingApprovalId === undefined ? "not_run" : "waits";
    }
    case "failed": {
      return output.notMade === true || output.result !== undefined
        ? "not_run"
        : "unconfirmed";
    }
    default: {
      return "unconfirmed";
    }
  }
};

export const truncatedNotice = (limit: number) =>
  `[truncated: the result was cut at ${limit} characters]`;

export const mcpReceiptReport = {
  changeResultOf: mcpChangeResultOf,
  fixTarget: {
    keyOf: ({
      connection = "",
      tool,
    }: {
      readonly connection?: string | undefined;
      readonly tool: string;
    }) => JSON.stringify([connection, tool]),
    isMiss: () => false,
    coversEveryTry: true,
  },
} as const;
