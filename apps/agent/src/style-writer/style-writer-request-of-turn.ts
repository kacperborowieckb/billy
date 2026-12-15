import { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { answeringTurnEventIdOf, Journal } from "../journal/journal.ts";
import { McpConnections } from "../mcp/mcp-connections.ts";
import { callMcpToolToolName } from "../mcp/mcp-tool-names.ts";
import { Conversation } from "../personal-agent/conversation.ts";
import { deliveryStateOfEntries } from "../personal-agent/delivery.ts";
import { Inbox } from "../personal-agent/inbox.ts";
import type { OwnWords } from "../personal-agent/own-words.ts";
import { assistantPartsOf, isToolCall } from "../personal-agent/tool-steps.ts";
import { isStyleRule } from "../profile/learned-style-rule.ts";
import { Profile } from "../profile/profile.ts";
import { callNameOf } from "../settings/settings-names.ts";
import { Redactor } from "../tracing/redactor.ts";
import { replyFactsOf } from "./reply-facts.ts";
import type {
  StyleWriterMessage,
  StyleWriterRequest,
} from "./style-writer-request.ts";

export interface StyleTurn {
  readonly burstEventIds: readonly string[];
  readonly newestEventId: string;
  readonly behavior: BehaviorConfig;
  readonly localToolNames: ReadonlySet<string>;
}

const serviceToolNamesOf = Effect.fnUntraced(function* serviceToolNamesOf(
  turnEventId: string
) {
  const journal = yield* Journal;
  const { catalog } = yield* McpConnections;
  return (yield* journal.readForEvent(turnEventId)).flatMap(({ record }) =>
    record._tag === "McpToolCalled" &&
    catalog.some(
      (entry) =>
        entry.catalogId === record.catalogId &&
        entry.tools.some((tool) => tool.name === record.tool)
    )
      ? [`${record.catalogId}.${record.tool}`]
      : []
  );
});

const calledToolNamesOf = Effect.fnUntraced(function* calledToolNamesOf(
  turnEventId: string,
  localToolNames: ReadonlySet<string>
) {
  const conversation = yield* Conversation;
  const local = (yield* conversation.stepsOfTurn(turnEventId)).flatMap(
    (message) =>
      assistantPartsOf(message)
        .filter(isToolCall)
        .filter(
          ({ toolName }) =>
            toolName !== callMcpToolToolName && localToolNames.has(toolName)
        )
        .map(callNameOf)
  );
  return [...local, ...(yield* serviceToolNamesOf(turnEventId))];
});

const sentReplyOf = Effect.fnUntraced(function* sentReplyOf(
  turnEventId: string,
  localToolNames: ReadonlySet<string>
) {
  const journal = yield* Journal;
  const state = deliveryStateOfEntries(
    yield* journal.readForEvent(turnEventId)
  );
  if (state._tag !== "Sent" || state.text === undefined) {
    return;
  }
  return state.reaction === undefined
    ? replyFactsOf(
        state.text,
        yield* calledToolNamesOf(turnEventId, localToolNames)
      )
    : undefined;
});

const turnOfOwnWords = Effect.fnUntraced(function* turnOfOwnWords(
  words: OwnWords
) {
  const journal = yield* Journal;
  const entries = yield* journal.readForEvent(words.eventId);
  return {
    ...words,
    turnEventId: answeringTurnEventIdOf(entries) ?? words.eventId,
  };
});

const messagesWithReplies = Effect.fnUntraced(function* messagesWithReplies(
  ownWords: readonly OwnWords[],
  { burstEventIds, localToolNames }: StyleTurn
) {
  const redactor = yield* Redactor;
  const answered = yield* Effect.forEach(ownWords, turnOfOwnWords, {
    concurrency: 1,
  });
  const messageOf = Effect.fnUntraced(function* messageOf(
    { eventId, text, turnEventId }: (typeof answered)[number],
    index: number
  ) {
    const message = {
      text: redactor.redact(text),
      current: burstEventIds.includes(eventId),
    };
    const lastOfItsTurn = answered[index + 1]?.turnEventId !== turnEventId;
    const reply = lastOfItsTurn
      ? yield* sentReplyOf(turnEventId, localToolNames)
      : undefined;
    return (
      reply === undefined ? message : { ...message, reply }
    ) satisfies StyleWriterMessage;
  });
  return yield* Effect.forEach(answered, messageOf, { concurrency: 1 });
});

export const styleWriterRequestOf = Effect.fnUntraced(
  function* styleWriterRequestOf(turn: StyleTurn) {
    const inbox = yield* Inbox;
    const profile = yield* Profile;
    const ownWords = yield* inbox.newestOwnWordsThrough(
      turn.newestEventId,
      turn.behavior.styleWriterRecentOwnerMessages
    );
    return {
      ownerMessages: yield* messagesWithReplies(ownWords, turn),
      styleRules: (yield* profile.read)
        .filter(isStyleRule)
        .map(({ entryId, source, text }) => ({ id: entryId, source, text })),
    } satisfies StyleWriterRequest;
  }
);
