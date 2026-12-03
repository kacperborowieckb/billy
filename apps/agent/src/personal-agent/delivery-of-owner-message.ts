import { and, desc, eq } from "drizzle-orm";
import { Effect } from "effect";

import type { DeliveryOfOwnerMessage } from "../edge/operator-contract.ts";
import { Journal, answeringTurnEventIdOf } from "../journal/journal.ts";
import type { JournalEntry } from "../journal/journal.ts";
import { AgentStorage } from "./agent-storage.ts";
import { inboxEvents } from "./storage-schema.ts";

interface SentChannelMessages {
  readonly messages: readonly string[];
  readonly reactions: readonly string[];
}

const sentChannelMessagesOf = (
  entries: readonly JournalEntry[]
): SentChannelMessages => {
  const messages: string[] = [];
  const reactions: string[] = [];
  let planIsReaction = false;
  for (const { record } of entries) {
    if (record._tag === "ReplyPlanned") {
      planIsReaction = record.reaction !== undefined;
    }
    if (record._tag === "ReplySent") {
      (planIsReaction ? reactions : messages).push(
        ...(record.earlierChannelMessageIds ?? []),
        record.channelMessageId
      );
    }
  }
  return { messages, reactions };
};

const settledDeliveryOf = (
  turnEntries: readonly JournalEntry[]
): DeliveryOfOwnerMessage => {
  const { messages, reactions } = sentChannelMessagesOf(turnEntries);
  if (messages.length > 0) {
    return { outcome: "replied", channelMessageIds: messages };
  }
  if (reactions.length > 0) {
    return { outcome: "reacted", channelMessageIds: [] };
  }
  return turnEntries.some(({ record }) => record._tag === "StayedSilent")
    ? { outcome: "silent", channelMessageIds: [] }
    : { outcome: "none", channelMessageIds: [] };
};

export const deliveryOfOwnerMessage = Effect.fnUntraced(
  function* deliveryOfOwnerMessage(channelMessageId: string) {
    const { database } = yield* AgentStorage;
    const journal = yield* Journal;
    const [row] = yield* database
      .select({ eventId: inboxEvents.eventId, state: inboxEvents.state })
      .from(inboxEvents)
      .where(
        and(
          eq(inboxEvents.kind, "OwnerMessage"),
          eq(inboxEvents.channelMessageId, channelMessageId)
        )
      )
      .orderBy(desc(inboxEvents.sequence))
      .limit(1);
    if (row === undefined) {
      return null;
    }
    if (row.state === "pending") {
      return {
        outcome: "pending",
        channelMessageIds: [],
      } satisfies DeliveryOfOwnerMessage;
    }
    const turnEventId =
      answeringTurnEventIdOf(yield* journal.readForEvent(row.eventId)) ??
      row.eventId;
    return settledDeliveryOf(yield* journal.readForEvent(turnEventId));
  }
);
