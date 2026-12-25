import type { ModelMessage, ToolResultPart } from "ai";
import { DateTime, Effect } from "effect";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import {
  leastTrusted,
  markUntrustedContent,
  trustLevelOfContent,
} from "../src/notes/note.ts";
import { summaryMessage } from "../src/personal-agent/compaction-prompt.ts";
import { Conversation } from "../src/personal-agent/conversation.ts";
import { Inbox } from "../src/personal-agent/inbox.ts";
import {
  openItemsOf,
  openItemsText,
} from "../src/personal-agent/open-items.ts";
import {
  replied,
  storeFinishedTurn,
} from "../src/personal-agent/stored-turn.ts";
import { turnContextBlock } from "../src/personal-agent/turn-context.ts";
import { ownerCurrentTimeText } from "../src/time/owner-current-time.ts";
import { Redactor } from "../src/tracing/redactor.ts";
import type {
  SeedChat,
  SeedChatToolCall,
  SeedChatTurn,
} from "./eval-contract.ts";

const beforeEveryRow = 0;

const outputOfCall = (call: SeedChatToolCall): ToolResultPart["output"] =>
  "ownResult" in call
    ? { type: "json", value: call.ownResult }
    : { type: "text", value: markUntrustedContent(call.outsideText) };

const stepsOfCall = (
  call: SeedChatToolCall,
  toolCallId: string
): readonly ModelMessage[] => [
  {
    role: "assistant",
    content: [
      {
        type: "tool-call",
        toolCallId,
        toolName: call.tool,
        input: call.input,
      },
    ],
  },
  {
    role: "tool",
    content: [
      {
        type: "tool-result",
        toolCallId,
        toolName: call.tool,
        output: outputOfCall(call),
      },
    ],
  },
];

const seedAnsweredMessage = Effect.fnUntraced(function* seedAnsweredMessage(
  text: string,
  eventId: string
) {
  const inbox = yield* Inbox;
  yield* inbox.storeEvent(
    {
      _tag: "OwnerMessage",
      channel: "telegram",
      channelUpdateId: eventId,
      conversationId: eventId,
      channelMessageId: eventId,
      text,
      sentAt: DateTime.formatIso(yield* DateTime.now),
    },
    eventId
  );
  const seeded = yield* inbox.pending;
  yield* inbox.markDone(seeded.filter((event) => event.eventId === eventId));
});

const seedChatTurn = Effect.fnUntraced(function* seedChatTurn(
  { ownerText, toolCalls, reply }: SeedChatTurn,
  eventId: string
) {
  const conversation = yield* Conversation;
  yield* seedAnsweredMessage(ownerText, eventId);
  const steps = (toolCalls ?? []).flatMap((call, position) =>
    stepsOfCall(call, `${eventId}-call-${position}`)
  );
  const ownTrustLevel = trustLevelOfContent(steps);
  yield* storeFinishedTurn({
    eventId,
    turnContext: turnContextBlock(
      yield* ownerCurrentTimeText(defaultBehaviorConfig),
      []
    ),
    inputs: [{ role: "user", content: ownerText }],
    steps,
    ending: replied(reply),
    trustLevel: leastTrusted([
      ownTrustLevel,
      yield* conversation.uncompactedTrustLevel,
    ]),
    ownTrustLevel,
  });
});

const seedSummary = Effect.fnUntraced(function* seedSummary(
  summary: string,
  eventId: string
) {
  yield* (yield* Conversation).replaceWithSummary({
    compactionId: `${eventId}-compaction`,
    lastCompactedSequence: beforeEveryRow,
    message: summaryMessage(
      summary,
      openItemsText(yield* openItemsOf(defaultBehaviorConfig))
    ),
    trustLevel: "owner",
    sourceConnections: [],
  });
});

const noSecrets = Redactor.layer([]);

export const seedChat = Effect.fnUntraced(function* seedChat(
  { summary, turns }: SeedChat,
  eventId: string
) {
  if (summary !== undefined) {
    yield* seedSummary(summary, eventId);
  }
  yield* Effect.forEach(
    turns,
    (turn, position) => seedChatTurn(turn, `${eventId}-chat-${position + 1}`),
    { discard: true }
  );
}, Effect.provide(noSecrets));
