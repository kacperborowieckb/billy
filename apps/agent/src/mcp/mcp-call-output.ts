import { Schema } from "effect";

import { mcpCallStatuses } from "../personal-agent/storage-values.ts";
import { SpokenChangeSchema } from "../receipt/spoken-change.ts";
import type { ChangeResult, SavedItem } from "../receipt/tool-change.ts";
import { mcpNamesIn } from "./mcp-spoken-change.ts";

export const McpCallOutputSchema = Schema.Struct({
  connection: Schema.String,
  tool: Schema.String,
  status: Schema.Literals([...mcpCallStatuses, "queued"]),
  result: Schema.optionalKey(Schema.String),
  truncated: Schema.optionalKey(Schema.Literal(true)),
  notice: Schema.optionalKey(Schema.String),
  canBeUndone: Schema.optionalKey(Schema.Literal(true)),
  notMade: Schema.optionalKey(Schema.Literal(true)),
  notSent: Schema.optionalKey(Schema.Literal(true)),
  pendingApprovalId: Schema.optionalKey(Schema.String),
  boundedRead: Schema.optionalKey(Schema.Literal(true)),
  ownAccountRead: Schema.optionalKey(Schema.Literal(true)),
  savedLine: Schema.optionalKey(Schema.String),
  savedItem: Schema.optionalKey(SpokenChangeSchema),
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
      if (output.savedLine !== undefined) {
        return "listed_as_saved";
      }
      return output.unconfirmed === true ? "unconfirmed" : "ran";
    }
    case "queued": {
      return output.canBeUndone === true ? "queued_undoable" : "queued";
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

export const mcpSavedItemsOf = (output: unknown): readonly SavedItem[] =>
  isMcpCallOutput(output) && output.savedLine !== undefined
    ? [
        {
          ownerLine: output.savedLine,
          savedAs: `private item in ${output.connection}`,
          ...(output.savedItem === undefined
            ? {}
            : { spoken: output.savedItem }),
        },
      ]
    : [];

export const truncatedNotice = (limit: number) =>
  `[truncated: the result was cut at ${limit} characters]`;

export const mcpReceiptReport = {
  changeResultOf: mcpChangeResultOf,
  savedItemsOf: mcpSavedItemsOf,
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
    recordNamesOf: ({ arguments: args }: { readonly arguments?: unknown }) =>
      mcpNamesIn(args),
  },
} as const;
