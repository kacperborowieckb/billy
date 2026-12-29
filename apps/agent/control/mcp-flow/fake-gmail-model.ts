import { Option, Schema } from "effect";

import { connectionsToolName } from "../../src/mcp/connections-tool-names.ts";
import { callMcpToolToolName } from "../../src/mcp/mcp-tool-names.ts";
import { triggerToolName } from "../../src/trigger/trigger-values.ts";
import { fakeGmailChanges } from "./fake-gmail-changes.ts";
import type { FakeGmailChange } from "./fake-gmail-changes.ts";
import { fakeGmailAna } from "./fake-gmail-inbox.ts";
import { fakeGmailWatchOf, fakeGmailWatchRequest } from "./fake-gmail-watch.ts";
import { gmailCatalogEntry } from "./gmail-profile-entry.ts";

export const fakeGmailConnectMessage = "connect my Gmail";

export const fakeGmailTripQuestion = "What did Ana write about the trip?";

export const fakeGmailReplyRequest = "Answer Ana that Friday works";

export const fakeGmailReplyText = "Hi Ana, Friday works for me. See you there!";

export const fakeGmailMailRequest = "Write Ben that the hotel is booked";

export const fakeGmailMailToBen = {
  to: ["ben@example.com"],
  subject: "The hotel in Porto",
  body: "Hi Ben, the hotel is booked for two nights.",
};

export const fakeGmailDraftRequest = "Save a draft to Ana that says yes";

export const fakeGmailDraftText = "Yes, Friday works.";

export const fakeGmailDraftReply = "The draft for Ana is ready.";

export const fakeGmailDisconnectMessage = "disconnect my Gmail";

const connection = gmailCatalogEntry.catalogId;

const say = (content: string) => ({ role: "assistant", content });

const toolCall = (name: string, input: unknown, id = name) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: `gmail-${id}`,
      type: "function",
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});

const gmailCall = (tool: string, args: Readonly<Record<string, unknown>>) =>
  toolCall(callMcpToolToolName, { connection, tool, arguments: args }, tool);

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
    Schema.Struct({
      id: Schema.String,
      sender: Schema.String,
      subject: Schema.String,
      plaintextBody: Schema.String,
    })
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

type TripThread = typeof ThreadSchema.Type;

const withTripThread = (
  toolResult: string | undefined,
  next: (thread: TripThread) => ReturnType<typeof say | typeof toolCall>,
  otherwise: (toolResult: string) => ReturnType<typeof say>
) => {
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
  return Option.isSome(thread) ? next(thread.value) : otherwise(toolResult);
};

const answerTripQuestion = (toolResult: string | undefined) =>
  withTripThread(
    toolResult,
    ({ messages }) => say(`Ana wrote: ${messages.at(-1)?.plaintextBody}`),
    (result) => say(`I could not read your mail: ${result}`)
  );

const cardAnnouncement = say("Here is the mail. Tap Send if it is right.");

const answerReplyRequest = (toolResult: string | undefined) =>
  withTripThread(
    toolResult,
    ({ messages }) =>
      gmailCall("reply", {
        messageId: messages.at(-1)?.id,
        body: fakeGmailReplyText,
      }),
    () => cardAnnouncement
  );

const answerChange =
  ({ tool, arguments: args, reply }: FakeGmailChange) =>
  (toolResult: string | undefined) =>
    toolResult === undefined ? gmailCall(tool, args) : say(reply);

const changeAnswers = Object.fromEntries(
  Object.values(fakeGmailChanges).map((change: FakeGmailChange) => [
    change.request,
    answerChange(change),
  ])
);

const answerDraftRequest = (toolResult: string | undefined) =>
  withTripThread(
    toolResult,
    ({ messages }) => {
      const original = messages.at(-1);
      return gmailCall("create_draft", {
        to: [original?.sender],
        subject: original?.subject,
        body: fakeGmailDraftText,
        replyToMessageId: original?.id,
      });
    },
    () => say(fakeGmailDraftReply)
  );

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
      ? toolCall(connectionsToolName, { op: "connect", connection })
      : say("Tap the button to connect Gmail."),
  [fakeGmailTripQuestion]: answerTripQuestion,
  [fakeGmailReplyRequest]: answerReplyRequest,
  [fakeGmailMailRequest]: (toolResult) =>
    toolResult === undefined
      ? gmailCall("send_message", fakeGmailMailToBen)
      : cardAnnouncement,
  [fakeGmailWatchRequest]: (toolResult) =>
    toolResult === undefined
      ? toolCall(triggerToolName, fakeGmailWatchOf(fakeGmailAna))
      : say("Tap Start to watch."),
  ...changeAnswers,
  [fakeGmailDraftRequest]: answerDraftRequest,
  [fakeGmailDisconnectMessage]: (toolResult) =>
    toolResult === undefined
      ? toolCall(connectionsToolName, { op: "disconnect", connection })
      : say("I asked you to confirm the disconnect."),
};

export const isFakeGmailMessage = (ownerText: string) =>
  Object.hasOwn(answers, ownerText);

export const fakeGmailMessage = (
  ownerText: string,
  toolResult: string | undefined
) => answers[ownerText]?.(toolResult) ?? say("Unknown Gmail message.");
