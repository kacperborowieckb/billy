import { Option, Schema } from "effect";

import {
  secondTestMcpCatalogId,
  testMcpCatalogEntry,
  testMcpCatalogId,
} from "../src/mcp/mcp-test-catalog.ts";
import { scheduledTaskMarker } from "../src/personal-agent/scheduled-task-section.ts";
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

const toolCall = (id: string, read: FakeRead) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id,
      type: "function",
      function: { name: "call_mcp_tool", arguments: JSON.stringify(read) },
    },
  ],
});

const textSearch = (id: string, connection: string) =>
  toolCall(id, { connection, tool: "search", arguments: { query: "pages" } });

const decodeOutput = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      connection: Schema.String,
      tool: Schema.String,
      result: Schema.String,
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

const replyToBoundedRead = (toolResult: string) =>
  Option.match(decodeOutput(toolResult), {
    onNone: () => reply(unprovenReply),
    onSome: ({ result }) =>
      reply(
        `${fakeBoundedReadReplyPrefix}${result.includes("Trip plan") ? "Trip plan" : "nothing"}`
      ),
  });

const isSourceRuleDenial = (toolResult: string) =>
  toolResult.includes(sourceRuleDenialPart);

const stepAfterBoundedRead = (boundedRead: string, textReadAfter?: string) => {
  if (textReadAfter === undefined) {
    return textSearch("call-text-read-after-bounded", secondTestMcpCatalogId);
  }
  return isSourceRuleDenial(textReadAfter)
    ? replyToBoundedRead(boundedRead)
    : reply(unprovenReply);
};

const nextStepAfter = ([first, second, third, fourth]: readonly string[]) => {
  if (first === undefined) {
    return textSearch("call-first-read", testMcpCatalogId);
  }
  if (!isFirstRead(first)) {
    return reply(unprovenReply);
  }
  if (second === undefined) {
    return textSearch("call-text-read", secondTestMcpCatalogId);
  }
  if (!isSourceRuleDenial(second)) {
    return reply(unprovenReply);
  }
  return third === undefined
    ? toolCall("call-bounded-read", {
        connection: secondTestMcpCatalogId,
        tool: "list_changes",
        arguments: { since: "2026-12-01", until: "2026-12-07" },
      })
    : stepAfterBoundedRead(third, fourth);
};

export const fakeBoundedReadAnswer = (
  messages: (typeof ChatCompletionBodySchema.Type)["messages"]
) =>
  lastOwnerText(messages) === fakeBoundedReadPrompt &&
  instructionsAndContextOf(messages).includes(scheduledTaskMarker)
    ? nextStepAfter(toolResultsOf(messages))
    : undefined;
