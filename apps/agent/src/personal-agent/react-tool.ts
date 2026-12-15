import { Option, Schema } from "effect";

import { effectInputSchema } from "../model-gateway/agent-tool.ts";
import type { PendingToolCall } from "../model-gateway/model-step.ts";
import { outcomeTool } from "../model-gateway/outcome-tool.ts";
import type { ReactionOutcome } from "./turn-record.ts";

export const reactToolName = "react";

export const reactionAfterFailureMessage =
  "Reaction refused: a tool call that changes Owner data failed in this Turn. Answer the Owner with a text that says what did not work.";

export const reactionBesideReceiptMessage =
  "Reaction refused: code adds a Receipt line under your message, so the Owner must get a text reply. Answer the Owner with a short text that says what you did.";

export const reactionAcceptedOutput = (emoji: string) =>
  ({ outcome: "reaction", emoji }) as const;

const ReactInputSchema = Schema.Struct({ emoji: Schema.String });

export const reactTool = outcomeTool({
  ability: {
    group: "Answers without text",
    hint: "Answer with one emoji reaction when nothing needs to be said.",
    core: true,
  },
  description:
    'End the Turn with one emoji reaction on the newest message of the Owner, and send no text. It is the usual answer when nothing needs to be said. Use it for an acknowledgement such as "ok", "good", or "thanks". Also use it for news that a task is done, or a thing that you saved. Pick the emoji that fits this message, with some personality, and do not always pick the same one. For example, "buy milk" can get ✍, and "done with the report" can get 🔥. An "ok" to your plan can get 🫡. Use only an emoji from the list in the instructions. Never use it when something failed or when the Owner asked a question. Code refuses it after a failed change, and then you answer with text.',
  inputSchema: effectInputSchema(ReactInputSchema),
});

export const reactSectionFor = (reactionChoices: readonly string[]) =>
  `When the Owner sent something that needs no words back, call ${reactToolName} with one emoji instead of writing a reply, and write nothing else. A reaction is your usual answer to an acknowledgement such as "ok", "good", "thanks", or "got it". It is also the usual answer to news that a task is done, and to a thing that you saved. Choose the emoji that fits this message, change it from message to message, and jokes are welcome. Choose only from these reactions: ${reactionChoices.join(" ")}. A reaction means that what the Owner asked for really happened. When the Owner asked a question, asked for something that you could not do, or something failed, answer with text.`;

const decodeReactInput = Schema.decodeUnknownOption(
  Schema.fromJsonString(ReactInputSchema)
);

export const requestedEmojiOf = (calls: readonly PendingToolCall[]) => {
  const call = calls.find((pending) => pending.name === reactToolName);
  if (call === undefined) {
    return;
  }
  return decodeReactInput(call.input).pipe(
    Option.map((input) => input.emoji),
    Option.getOrElse(() => "")
  );
};

export const reactionFor = (
  requested: string,
  allowedReaction: (emoji: string) => string | undefined,
  defaultReaction: string
): ReactionOutcome => {
  const emoji = allowedReaction(requested) ?? defaultReaction;
  return emoji === requested ? { emoji } : { emoji, requestedEmoji: requested };
};
