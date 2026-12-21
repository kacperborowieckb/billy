import { Option, Schema } from "effect";

import {
  callMcpToolToolName,
  connectMcpServerToolName,
  disconnectMcpConnectionToolName,
} from "../../src/mcp/mcp-tool-names.ts";
import { gmailCatalogEntry } from "./gmail-profile-entry.ts";

export const fakeGmailConnectMessage = "connect my Gmail";

export const fakeGmailTripQuestion = "What did Ana write about the trip?";

export const fakeGmailDisconnectMessage = "disconnect my Gmail";

const connection = gmailCatalogEntry.catalogId;

const say = (content: string) => ({ role: "assistant", content });

const toolCall = (name: string, input: unknown) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: `gmail-${name}`,
      type: "function",
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});

const gmailCall = (tool: string, args: Readonly<Record<string, unknown>>) =>
  toolCall(callMcpToolToolName, { connection, tool, arguments: args });

const decodeCallOutput = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({ tool: Schema.String, result: Schema.String })
  )
);

const ThreadsSchema = Schema.Struct({
  threads: Schema.NonEmptyArray(Schema.Struct({ id: Schema.String })),
});

const ThreadSchema = Schema.Struct({
  messages: Schema.NonEmptyArray(
    Schema.Struct({ sender: Schema.String, plaintextBody: Schema.String })
  ),
});

const jsonInside = (text: string) =>
  text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);

const decodeThreads = Schema.decodeUnknownOption(
  Schema.fromJsonString(ThreadsSchema)
);

const decodeThread = Schema.decodeUnknownOption(
  Schema.fromJsonString(ThreadSchema)
);

const answerTripQuestion = (toolResult: string | undefined) => {
  if (toolResult === undefined) {
    return gmailCall("search_threads", { query: "from:ana trip" });
  }
  const result = decodeCallOutput(toolResult).pipe(
    Option.map((output) => jsonInside(output.result))
  );
  const found = Option.flatMap(result, decodeThreads);
  if (Option.isSome(found)) {
    return gmailCall("get_thread", { threadId: found.value.threads[0].id });
  }
  const thread = Option.flatMap(result, decodeThread);
  return Option.isSome(thread)
    ? say(`Ana wrote: ${thread.value.messages.at(-1)?.plaintextBody}`)
    : say(`I could not read your mail: ${toolResult}`);
};

const answers: Readonly<
  Record<
    string,
    (
      toolResult: string | undefined
    ) => ReturnType<typeof say> | ReturnType<typeof toolCall>
  >
> = {
  [fakeGmailConnectMessage]: (toolResult) =>
    toolResult === undefined
      ? toolCall(connectMcpServerToolName, { connection })
      : say("Tap the button to connect Gmail."),
  [fakeGmailTripQuestion]: answerTripQuestion,
  [fakeGmailDisconnectMessage]: (toolResult) =>
    toolResult === undefined
      ? toolCall(disconnectMcpConnectionToolName, { connection })
      : say("I asked you to confirm the disconnect."),
};

export const isFakeGmailMessage = (ownerText: string) =>
  Object.hasOwn(answers, ownerText);

export const fakeGmailMessage = (
  ownerText: string,
  toolResult: string | undefined
) => answers[ownerText]?.(toolResult) ?? say("Unknown Gmail message.");
