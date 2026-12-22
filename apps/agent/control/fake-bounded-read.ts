import { Option, Schema } from "effect";

import {
  secondTestMcpCatalogId,
  testMcpCatalogEntry,
  testMcpCatalogId,
} from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { scheduledTaskMarker } from "../src/personal-agent/scheduled-task-section.ts";
import { searchWebToolName } from "../src/web-search/web-search-names.ts";
import {
  instructionsAndContextOf,
  lastOwnerText,
  toolResultsOf,
} from "./fake-completion.ts";
import type { ChatCompletionBodySchema } from "./fake-completion.ts";

export const fakeBoundedReadPrompt = "read the changes";

export const fakeBoundedReadReplyPrefix = "Bounded read result: ";

const sourceRuleDenialPart = "sends data to an outside destination";

const unprovenReply =
  "The calls did not run as the proof needs them, so this run proves nothing.";

const { displayName: firstServiceName } = testMcpCatalogEntry("");

interface FakeRead {
  readonly connection: string;
  readonly tool: string;
  readonly arguments: Record<string, unknown>;
}

const toolCall = (id: string, name: string, input: unknown) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id,
      type: "function",
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});

const readCall = (id: string, read: FakeRead) =>
  toolCall(id, callMcpToolToolName, read);

const textSearch = (id: string, connection: string) =>
  readCall(id, { connection, tool: "search", arguments: { query: "pages" } });

const decodeOutput = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      connection: Schema.String,
      tool: Schema.String,
      result: Schema.String,
      boundedRead: Schema.optionalKey(Schema.Literal(true)),
      ownAccountRead: Schema.optionalKey(Schema.Literal(true)),
    })
  )
);

const reply = (content: string) => ({ role: "assistant", content });

const isFirstRead = (toolResult: string) =>
  Option.exists(
    decodeOutput(toolResult),
    ({ connection, tool }) =>
      connection === firstServiceName && tool === "search"
  );

const isOwnAccountRead = (toolResult: string) =>
  Option.exists(
    decodeOutput(toolResult),
    ({ ownAccountRead }) => ownAccountRead === true
  );

const isBoundedRead = (toolResult: string) =>
  Option.exists(
    decodeOutput(toolResult),
    ({ boundedRead }) => boundedRead === true
  );

const isSourceRuleDenial = (toolResult: string) =>
  toolResult.includes(sourceRuleDenialPart);

const replyToBoundedRead = (toolResult: string) =>
  reply(
    `${fakeBoundedReadReplyPrefix}${toolResult.includes("Trip plan") ? "Trip plan" : "nothing"}`
  );

const steps = [
  {
    call: textSearch("call-first-read", testMcpCatalogId),
    isAsExpected: isFirstRead,
  },
  {
    call: textSearch("call-own-account-read", secondTestMcpCatalogId),
    isAsExpected: isOwnAccountRead,
  },
  {
    call: toolCall("call-web-search", searchWebToolName, { query: "pages" }),
    isAsExpected: isSourceRuleDenial,
  },
  {
    call: readCall("call-bounded-read", {
      connection: secondTestMcpCatalogId,
      tool: "list_changes",
      arguments: { since: "2026-12-01", until: "2026-12-07" },
    }),
    isAsExpected: isBoundedRead,
  },
];

const nextStepAfter = (toolResults: readonly string[]) => {
  const ranAsExpected = toolResults.every(
    (toolResult, index) => steps[index]?.isAsExpected(toolResult) === true
  );
  return ranAsExpected
    ? (steps[toolResults.length]?.call ??
        replyToBoundedRead(toolResults.at(-1) ?? ""))
    : reply(unprovenReply);
};

export const fakeBoundedReadAnswer = (
  messages: (typeof ChatCompletionBodySchema.Type)["messages"]
) =>
  lastOwnerText(messages) === fakeBoundedReadPrompt &&
  instructionsAndContextOf(messages).includes(scheduledTaskMarker)
    ? nextStepAfter(toolResultsOf(messages))
    : undefined;
