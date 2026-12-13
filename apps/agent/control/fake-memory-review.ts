import { Schema } from "effect";

import type { AskFact } from "../src/night-review/ask-fact-change.ts";
import type { CloseLoop } from "../src/night-review/close-loop-change.ts";
import { memoryReviewMarker } from "../src/night-review/memory-review-instructions.ts";
import { MemoryReviewRequestSchema } from "../src/night-review/memory-review-request.ts";
import type { ReplaceNote } from "../src/night-review/replace-note-change.ts";
import type { SaveFact } from "../src/night-review/save-fact-change.ts";
import type { ChatCompletionBodySchema } from "./fake-completion.ts";

type ChatMessages = (typeof ChatCompletionBodySchema.Type)["messages"];

export const fakePassingFactPrefix = "by the way: ";

export const fakeOutdatedFactPrefix = "not anymore: ";

export const fakeFinishedPrefix = "already done: ";

export const fakeBrokenAnswerPrefix = "broken answer: ";

export const isFakeMemoryReviewRequest = (messages: ChatMessages) =>
  messages.some(
    (message) =>
      message.role === "system" &&
      String(message.content).startsWith(memoryReviewMarker)
  );

const decodeRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(MemoryReviewRequestSchema)
);

export const fakeMemoryReviewMessage = (messages: ChatMessages) => {
  const request = decodeRequest(
    String(messages.find((message) => message.role === "user")?.content)
  );
  if (
    request.ownerMessages.some(({ text }) =>
      text.startsWith(fakeBrokenAnswerPrefix)
    )
  ) {
    return { role: "assistant", content: "No changes tonight." };
  }
  const saves = request.ownerMessages
    .filter(({ text }) => text.startsWith(fakePassingFactPrefix))
    .map(({ id, text }): SaveFact => ({
      kind: "save",
      fact: text.slice(fakePassingFactPrefix.length),
      message: id,
    }));
  const asks = request.ownerMessages
    .filter(({ text }) => text.startsWith(fakeOutdatedFactPrefix))
    .flatMap(({ id, text }) =>
      request.profileFacts
        .filter((fact) =>
          fact.text.includes(text.slice(fakeOutdatedFactPrefix.length))
        )
        .map((fact): AskFact => ({
          kind: "ask",
          profileFact: fact.id,
          message: id,
        }))
    );
  const textOfNote = new Map(request.notes.map(({ id, text }) => [id, text]));
  const replaces = request.noteComparisons.flatMap(({ note, similarNotes }) =>
    similarNotes
      .filter((other) =>
        textOfNote.get(note)?.startsWith(`${textOfNote.get(other)} `)
      )
      .map((other): ReplaceNote => ({
        kind: "replace",
        note: other,
        replacedBy: note,
      }))
  );
  const closes = request.ownerMessages
    .filter(({ text }) => text.startsWith(fakeFinishedPrefix))
    .flatMap(({ id, text }) =>
      request.openLoops
        .filter((openLoop) =>
          openLoop.text.includes(text.slice(fakeFinishedPrefix.length))
        )
        .map((openLoop): CloseLoop => ({
          kind: "close",
          openLoop: openLoop.id,
          reason: "done",
          message: id,
        }))
    );
  return {
    role: "assistant",
    content: JSON.stringify({
      changes: [...saves, ...closes, ...asks, ...replaces],
    }),
  };
};
