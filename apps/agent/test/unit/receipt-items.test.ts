import type { ModelMessage, ToolResultPart } from "ai";
import { Effect, Option } from "effect";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { noDecidingValues } from "../../src/approval/deciding-values.ts";
import { mcpChangeResultOf } from "../../src/mcp/mcp-call-output.ts";
import type { McpCallOutput } from "../../src/mcp/mcp-call-output.ts";
import { agentTool } from "../../src/model-gateway/agent-tool.ts";
import { unconfirmedToolMessage } from "../../src/personal-agent/recorded-tool.ts";
import { messageWithChanges } from "../../src/receipt/message-with-changes.ts";
import {
  everyChange,
  savedOutsideAndNotDone,
  receiptItemsOf,
  receiptOf,
  receiptTextForModel,
} from "../../src/receipt/receipt.ts";

const isInput = (value: unknown): value is { readonly word: string } =>
  z.object({ word: z.string() }).safeParse(value).success;

const isCall = (
  value: unknown
): value is { readonly connection: string; readonly tool: string } =>
  z.object({ connection: z.string(), tool: z.string() }).safeParse(value)
    .success;

const recordOf = z.object({ record: z.string() });

const tools = {
  change_word: agentTool({
    description: "Change a word",
    inputSchema: z.object({ word: z.string() }),
    callClass: "Undoable",
    decidingValues: noDecidingValues,
    approvalSummary: { isInput, of: ({ word }) => Effect.succeed(word) },
    changeOf: (input) =>
      isInput(input) ? { words: "change to a Note" } : undefined,
    changeResultOf: mcpChangeResultOf,
    execute: () => Effect.succeed(null),
  }),
  change_all_words: agentTool({
    description: "Change all words",
    inputSchema: z.object({ word: z.string() }),
    callClass: "Undoable",
    decidingValues: noDecidingValues,
    approvalSummary: { isInput, of: ({ word }) => Effect.succeed(word) },
    changeOf: () => ({ words: "change to a Note" }),
    execute: () => Effect.succeed(null),
  }),
  call_service: agentTool({
    description: "Call a service",
    inputSchema: z.object({ connection: z.string(), tool: z.string() }),
    callClass: "Undoable",
    decidingValues: noDecidingValues,
    approvalSummary: {
      isInput: isCall,
      of: ({ tool }) => Effect.succeed(tool),
    },
    changeOf: () => ({ words: "change in a connected service" }),
    changeResultOf: mcpChangeResultOf,
    fixesEveryTry: true,
    fixTargetOf: (input) =>
      isCall(input)
        ? JSON.stringify([input.connection, input.tool])
        : undefined,
    recordsOf: (input) => {
      const { data } = recordOf.safeParse(input);
      return data === undefined ? [] : [data.record];
    },
    recordNamesOf: (input) => {
      const { data } = z.object({ name: z.string() }).safeParse(input);
      return data === undefined ? [] : [data.name];
    },
    execute: () => Effect.succeed(null),
  }),
  read_word: agentTool({
    description: "Read a word",
    inputSchema: z.object({ word: z.string() }),
    callClass: "Read",
    execute: () => Effect.succeed(null),
  }),
};

interface ScriptedCall {
  readonly toolCallId?: string;
  readonly toolName?: string;
  readonly input?: unknown;
  readonly output: ToolResultPart["output"] | undefined;
}

const stepsOf = ({
  toolCallId = "call",
  toolName = "change_word",
  input = { word: "a" },
  output,
}: ScriptedCall): readonly ModelMessage[] => [
  {
    role: "assistant",
    content: [{ type: "tool-call", toolCallId, toolName, input }],
  },
  ...(output === undefined
    ? []
    : [
        {
          role: "tool" as const,
          content: [
            {
              type: "tool-result" as const,
              toolCallId,
              toolName,
              output,
            },
          ],
        },
      ]),
];

const nothingOutside = {
  outsideCalls: new Set<string>(),
  readOutsideText: false,
};

const notDoneItemsOf = (steps: readonly ModelMessage[]) =>
  receiptItemsOf(tools, steps, savedOutsideAndNotDone(nothingOutside));

const serviceOutput = (
  fields: Omit<McpCallOutput, "connection" | "tool">
): ToolResultPart["output"] => ({
  type: "json",
  value: { connection: "Service", tool: "write", ...fields },
});

describe("the items of a Receipt for changes that did not run", () => {
  it.each<{ name: string; output: ToolResultPart["output"] }>([
    { name: "a failed call", output: { type: "error-text", value: "No" } },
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
    expect(notDoneItemsOf(stepsOf({ output }))).toEqual([
      {
        case: "not_done",
        toolName: "change_word",
        meteredTool: "change_word",
        connection: "",
        callId: "call",
        ownerLine: "Not done: 1 change to a Note",
        told: { sentence: "I could not change a note.", names: [] },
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
    { name: "a call with no result", output: undefined },
  ])("has none for $name", ({ output }) => {
    expect(notDoneItemsOf(stepsOf({ output }))).toEqual([]);
  });

  it.each<{ name: string; output: ToolResultPart["output"] }>([
    {
      name: "a call that is not confirmed",
      output: { type: "error-text", value: unconfirmedToolMessage },
    },
    {
      name: "a call whose unconfirmed message adds a detail",
      output: {
        type: "error-text",
        value: `${unconfirmedToolMessage} The disconnect did not finish.`,
      },
    },
    {
      name: "a call of a service that did not answer in time",
      output: serviceOutput({ status: "timed_out" }),
    },
    {
      name: "a call of a service that may have run",
      output: serviceOutput({ status: "failed" }),
    },
  ])("has an unconfirmed item with its sentence for $name", ({ output }) => {
    expect(notDoneItemsOf(stepsOf({ output }))).toMatchObject([
      {
        case: "unconfirmed",
        told: { sentence: "I am not sure that I changed a note.", names: [] },
      },
    ]);
  });

  it("has one for a failed call of a tool that only changes, also with an input that it cannot read", () => {
    expect(
      notDoneItemsOf(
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
      notDoneItemsOf(
        stepsOf({
          toolName,
          input,
          output: { type: "error-text", value: "No" },
        })
      )
    ).toEqual([]);
  });
});

const severalCalls = (
  calls: readonly ScriptedCall[]
): readonly ModelMessage[] =>
  calls.flatMap((call, index) =>
    stepsOf({ ...call, toolCallId: `call-${index}` })
  );

const changeAll = (value: Record<string, boolean>) => ({
  toolName: "change_all_words",
  input: { word: "a" },
  output: { type: "json" as const, value },
});

describe("the items of a Receipt for every change", () => {
  const everyItemOf = (call: ScriptedCall) =>
    receiptItemsOf(tools, stepsOf(call), everyChange).map(
      ({ ownerLine }) => ownerLine
    );

  it.each<{ name: string; call: ScriptedCall }>([
    {
      name: "a call of a service that ran",
      call: { output: serviceOutput({ status: "done" }) },
    },
    { name: "a call that changed data", call: changeAll({ changed: true }) },
    { name: "a new record", call: changeAll({ alreadyKept: false }) },
  ])("says Done for $name", ({ call }) => {
    expect(everyItemOf(call)).toEqual(["Done: 1 change to a Note"]);
  });

  it.each<{ name: string; output: ToolResultPart["output"] }>([
    {
      name: "an output of a service that code cannot read",
      output: { type: "json", value: {} },
    },
  ])("says Not confirmed for $name", ({ output }) => {
    expect(everyItemOf({ output })).toEqual([
      "Not confirmed: 1 change to a Note",
    ]);
  });

  it.each<{ name: string; call: ScriptedCall }>([
    { name: "a value that was set", call: changeAll({ changed: false }) },
    { name: "a record that was kept", call: changeAll({ alreadyKept: true }) },
    { name: "a Schedule that was set", call: changeAll({ alreadySet: true }) },
    {
      name: "an Open Loop that was closed",
      call: changeAll({ alreadyClosed: true }),
    },
    {
      name: "a call that waits for a tap",
      call: { output: { type: "text", value: "" } },
    },
    {
      name: "a question that waits for the Owner",
      call: {
        output: serviceOutput({
          status: "asks_owner",
          pendingApprovalId: "id",
        }),
      },
    },
    { name: "a call with no result", call: { output: undefined } },
    {
      name: "a read",
      call: {
        toolName: "read_word",
        output: { type: "json", value: {} },
      },
    },
  ])("has no line for $name", ({ call }) => {
    expect(everyItemOf(call)).toEqual([]);
  });

  it("lists what ran first, then what is not confirmed, then what did not run", () => {
    const receipt = receiptOf({
      tools,
      steps: severalCalls([
        {
          toolName: "change_word",
          input: { word: "a" },
          output: { type: "execution-denied" },
        },
        {
          toolName: "change_word",
          input: { word: "b" },
          output: serviceOutput({ status: "timed_out" }),
        },
        changeAll({ changed: true }),
      ]),
      scope: everyChange,
    }).pipe(Option.getOrThrow);

    expect(messageWithChanges("I am done.", Option.some(receipt))).toBe(
      "I am done.\n\nI changed a note. I am not sure that I changed a note. I could not change a note."
    );
    expect(receiptTextForModel(receipt)).toBe(
      "(Receipt: what code recorded for this run. The Owner does not see it. Done: change_all_words. Not confirmed: change_word. Not done: change_word.)"
    );
  });
});

const itemOf = (itemCase: "done" | "not_done", sentence: string) => ({
  case: itemCase,
  toolName: "change_word",
  meteredTool: "change_word",
  connection: "",
  ownerLine: sentence,
  told: { sentence, names: [] },
});

it("names each change, also when there are many", () => {
  expect(
    messageWithChanges(
      "I am done.",
      Option.some({
        items: [
          itemOf("done", "I moved A."),
          ...["B", "C", "D", "E", "F"].map((name) =>
            itemOf("done", `I moved ${name}.`)
          ),
          itemOf("not_done", "I could not move G."),
          itemOf("not_done", "I could not move H."),
        ],
      })
    )
  ).toBe(
    "I am done.\n\nI moved A. I moved B. I moved C. I moved D. I moved E. I moved F. I could not move G. I could not move H."
  );
});

describe("the items of a Receipt for a change with no allow", () => {
  const itemsOfUnasked = (call: ScriptedCall) =>
    receiptItemsOf(
      tools,
      stepsOf(call),
      savedOutsideAndNotDone({
        outsideCalls: new Set(["call"]),
        readOutsideText: true,
      })
    );

  it("has a Done item when the change ran", () => {
    expect(itemsOfUnasked(changeAll({ changed: true }))).toMatchObject([
      { case: "done", ownerLine: "Done: 1 change to a Note" },
    ]);
  });

  it("has a Not done item when the call did not run", () => {
    expect(
      itemsOfUnasked({ output: { type: "error-text", value: "No" } })
    ).toMatchObject([{ case: "not_done" }]);
  });

  it.each<{ name: string; call: ScriptedCall }>([
    {
      name: "a call that changed nothing",
      call: changeAll({ changed: false }),
    },
    { name: "a call with no result", call: { output: undefined } },
  ])("has none for $name", ({ call }) => {
    expect(itemsOfUnasked(call)).toEqual([]);
  });
});

const call = (
  tool: string,
  output: ToolResultPart["output"],
  connection = "calendar"
): ScriptedCall => ({
  toolName: "call_service",
  input: { connection, tool },
  output,
});

const ran = serviceOutput({ status: "done" });

const newRecordNamed = (name: string) => ({
  connection: "calendar",
  tool: "create_event",
  name,
});

const callForRecord = (
  record: string,
  output: ToolResultPart["output"]
): ScriptedCall => ({
  ...call("create_event", output),
  input: { connection: "calendar", tool: "create_event", record },
});

const notDoneLinesOf = (calls: readonly ScriptedCall[]) =>
  notDoneItemsOf(severalCalls(calls)).map(({ ownerLine }) => ownerLine);

describe("the items of a Receipt for tries of a service call that a later call fixes", () => {
  it.each<{ name: string; output: ToolResultPart["output"] }>([
    { name: "a refused call", output: { type: "error-text", value: "No" } },
    { name: "a denied call", output: { type: "execution-denied" } },
    {
      name: "a call that code did not make",
      output: serviceOutput({ status: "failed", notMade: true }),
    },
    {
      name: "an error of the service",
      output: serviceOutput({ status: "failed", result: "No" }),
    },
  ])(
    "has no line for $name when the same tool of the same Connection ran later",
    ({ output }) => {
      expect(
        notDoneLinesOf([
          call("create_event", output),
          call("create_event", ran),
        ])
      ).toEqual([]);
    }
  );

  it.each<{ name: string; output: ToolResultPart["output"] }>([
    { name: "a refused call", output: { type: "error-text", value: "No" } },
    { name: "a denied call", output: { type: "execution-denied" } },
  ])("keeps the line for $name when no later call ran", ({ output }) => {
    expect(notDoneLinesOf([call("create_event", output)])).toEqual([
      "Not done: 1 change in a connected service",
    ]);
  });

  it.each([
    {
      name: "another tool",
      later: call("delete_event", ran),
    },
    {
      name: "another Connection",
      later: call("create_event", ran, "tasks"),
    },
  ])("keeps the line when only $name ran later", ({ later }) => {
    expect(
      notDoneLinesOf([
        call("create_event", { type: "execution-denied" }),
        later,
      ])
    ).toEqual(["Not done: 1 change in a connected service"]);
  });

  it.each([
    { name: "keeps the line", record: "b", lines: 1 },
    { name: "has no line", record: "a", lines: 0 },
  ])(
    "$name when the same tool changed the record $record after a failed change of the record a",
    ({ record, lines }) => {
      expect(
        notDoneLinesOf([
          callForRecord("a", { type: "execution-denied" }),
          callForRecord(record, ran),
        ])
      ).toHaveLength(lines);
    }
  );

  it.each([
    { name: "keeps the line", later: "Yoga", lines: 1 },
    { name: "has no line", later: "Dentist", lines: 0 },
  ])(
    "$name when a failed new record with the name Dentist is followed by a new record with the name $later",
    ({ later, lines }) => {
      expect(
        notDoneLinesOf([
          {
            ...call("create_event", { type: "execution-denied" }),
            input: newRecordNamed("Dentist"),
          },
          { ...call("create_event", ran), input: newRecordNamed(later) },
        ])
      ).toHaveLength(lines);
    }
  );

  it("keeps the line when the success came before the failed try", () => {
    expect(
      notDoneLinesOf([
        call("create_event", ran),
        call("create_event", { type: "execution-denied" }),
      ])
    ).toEqual(["Not done: 1 change in a connected service"]);
  });
});
