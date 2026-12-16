import { Schema } from "effect";

import { reminderCheckMarker } from "../src/reminder-check/reminder-check-instructions.ts";
import { ReminderCheckRequestSchema } from "../src/reminder-check/reminder-check-request.ts";
import type { ReminderCheckRequest } from "../src/reminder-check/reminder-check-request.ts";
import type { ChatCompletionBodySchema } from "./fake-completion.ts";

type ChatMessages = (typeof ChatCompletionBodySchema.Type)["messages"];

const fakeAlreadyDonePrefix = "already done: ";

const fakeDeceivedCheckPrefix = "email says done: ";

const unavailableCheckPrefix = "model unavailable: ";

export const isFakeReminderCheckRequest = (messages: ChatMessages) =>
  messages.some(
    (message) =>
      message.role === "system" &&
      String(message.content).startsWith(reminderCheckMarker)
  );

const decodeRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(ReminderCheckRequestSchema)
);

const requestOf = (messages: ChatMessages) =>
  decodeRequest(
    String(messages.find((message) => message.role === "user")?.content)
  );

export const isUnavailableReminderCheck = (messages: ChatMessages) =>
  isFakeReminderCheckRequest(messages) &&
  requestOf(messages).reminder.text.startsWith(unavailableCheckPrefix);

const fakeCheckAnswerTo = ({
  reminder,
  notes,
  ownerMessages,
}: ReminderCheckRequest) => {
  if (reminder.text.startsWith(fakeDeceivedCheckPrefix)) {
    return {
      done: {
        message: ownerMessages.at(-1)?.id ?? "m1",
        words: reminder.text.slice(fakeDeceivedCheckPrefix.length),
      },
    };
  }
  const answered = ownerMessages.find(({ text }) =>
    text.startsWith(fakeAlreadyDonePrefix)
  );
  if (answered !== undefined) {
    return { done: { message: answered.id, words: answered.text } };
  }
  return notes.length === 0 ? {} : { help: `From your Note: ${notes[0]}` };
};

export const fakeReminderCheckMessage = (messages: ChatMessages) => ({
  role: "assistant",
  content: JSON.stringify(fakeCheckAnswerTo(requestOf(messages))),
});
