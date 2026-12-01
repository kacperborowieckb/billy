import type { ModelMessage, ToolResultPart } from "ai";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { reportsMcpCallNotRun } from "../../src/mcp/mcp-call-output.ts";
import type { McpCallOutput } from "../../src/mcp/mcp-call-output.ts";
import { agentTool } from "../../src/model-gateway/agent-tool.ts";
import { unconfirmedToolMessage } from "../../src/personal-agent/recorded-tool.ts";
import { receiptItemsOf } from "../../src/receipt/receipt.ts";

const isInput = (value: unknown): value is { readonly word: string } =>
  z.object({ word: z.string() }).safeParse(value).success;

const tools = {
  change_word: agentTool({
    description: "Change a word",
    inputSchema: z.object({ word: z.string() }),
    riskClass: "change",
    approvalSummary: { isInput, of: ({ word }) => Effect.succeed(word) },
    changeOf: (input) =>
      isInput(input) ? { words: "change to a Note" } : undefined,
    reportsNotRun: reportsMcpCallNotRun,
    execute: () => Effect.succeed(null),
  }),
  change_all_words: agentTool({
    description: "Change all words",
    inputSchema: z.object({ word: z.string() }),
    riskClass: "change",
    approvalSummary: { isInput, of: ({ word }) => Effect.succeed(word) },
    changeOf: () => ({ words: "change to a Note" }),
    execute: () => Effect.succeed(null),
  }),
  read_word: agentTool({
    description: "Read a word",
    inputSchema: z.object({ word: z.string() }),
    riskClass: "read",
    execute: () => Effect.succeed(null),
  }),
};

interface ScriptedCall {
  readonly toolName?: string;
  readonly input?: unknown;
  readonly output: ToolResultPart["output"] | undefined;
}

const stepsOf = ({
  toolName = "change_word",
  input = { word: "a" },
  output,
}: ScriptedCall): readonly ModelMessage[] => [
  {
    role: "assistant",
    content: [{ type: "tool-call", toolCallId: "call", toolName, input }],
  },
  ...(output === undefined
    ? []
    : [
        {
          role: "tool" as const,
          content: [
            {
              type: "tool-result" as const,
              toolCallId: "call",
              toolName,
              output,
            },
          ],
        },
      ]),
];

const serviceOutput = (
  fields: Omit<McpCallOutput, "connection" | "tool">
): ToolResultPart["output"] => ({
  type: "json",
  value: { connection: "Service", tool: "write", ...fields },
});

describe("the items of a Receipt", () => {
  it.each<{ name: string; output: ToolResultPart["output"] }>([
    { name: "a failed call", output: { type: "error-text", value: "No" } },
    { name: "a call error", output: { type: "error-json", value: {} } },
    { name: "a denied call", output: { type: "execution-denied" } },
    {
      name: "an error of a service",
      output: serviceOutput({ status: "failed", result: "No" }),
    },
    {
      name: "a call that code did not make",
      output: serviceOutput({ status: "failed", notMade: true }),
    },
    {
      name: "a question that this run cannot ask",
      output: serviceOutput({ status: "asks_owner" }),
    },
  ])("has one for $name", ({ output }) => {
    expect(receiptItemsOf(tools, stepsOf({ output }))).toEqual([
      {
        case: "not_done",
        toolName: "change_word",
        meteredTool: "change_word",
        connection: "",
        ownerLine: "Not done: 1 change to a Note",
      },
    ]);
  });

  it.each<{ name: string; output: ToolResultPart["output"] | undefined }>([
    { name: "a call that ran", output: serviceOutput({ status: "done" }) },
    {
      name: "a call that waits for a tap",
      output: { type: "text", value: "" },
    },
    {
      name: "a question that waits for the Owner",
      output: serviceOutput({ status: "asks_owner", pendingApprovalId: "id" }),
    },
    {
      name: "a call that is not confirmed",
      output: { type: "error-text", value: unconfirmedToolMessage },
    },
    {
      name: "a call of a service that did not answer in time",
      output: serviceOutput({ status: "timed_out" }),
    },
    {
      name: "a call of a service that may have run",
      output: serviceOutput({ status: "failed" }),
    },
    { name: "a call with no result", output: undefined },
  ])("has none for $name", ({ output }) => {
    expect(receiptItemsOf(tools, stepsOf({ output }))).toEqual([]);
  });

  it("has none for a call whose unconfirmed message adds a detail", () => {
    expect(
      receiptItemsOf(
        tools,
        stepsOf({
          output: {
            type: "error-text",
            value: `${unconfirmedToolMessage} The disconnect did not finish.`,
          },
        })
      )
    ).toEqual([]);
  });

  it("has one for a failed call of a tool that only changes, also with an input that it cannot read", () => {
    expect(
      receiptItemsOf(
        tools,
        stepsOf({
          toolName: "change_all_words",
          input: {},
          output: { type: "error-text", value: "No" },
        })
      )
    ).toHaveLength(1);
  });

  it.each([
    { name: "a read", toolName: "read_word", input: { word: "a" } },
    { name: "an unknown tool", toolName: "other", input: { word: "a" } },
    {
      name: "an input that does not tell if the call changes",
      toolName: "change_word",
      input: {},
    },
  ])("has none for a failure of $name", ({ toolName, input }) => {
    expect(
      receiptItemsOf(
        tools,
        stepsOf({
          toolName,
          input,
          output: { type: "error-text", value: "No" },
        })
      )
    ).toEqual([]);
  });
});
