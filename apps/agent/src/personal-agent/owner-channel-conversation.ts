import { and, eq } from "drizzle-orm";
import { Context, DateTime, Effect, Layer } from "effect";

import type { ChannelName } from "../channels/channel-name.ts";
import type { OwnerMessage } from "../event.ts";
import { AgentStorage } from "./agent-storage.ts";
import { ownerChannelConversations } from "./storage-schema.ts";

export interface OwnerChannelConversationRecord {
  readonly channel: ChannelName;
  readonly conversationId: string;
}

const sentBefore = (sentAt: string, latestSentAt: string | null) =>
  latestSentAt !== null &&
  DateTime.isLessThan(
    DateTime.makeUnsafe(sentAt),
    DateTime.makeUnsafe(latestSentAt)
  );

const inConversation = (channel: ChannelName, conversationId: string) =>
  and(
    eq(ownerChannelConversations.channel, channel),
    eq(ownerChannelConversations.conversationId, conversationId)
  );

const makeOwnerChannelConversation = Effect.gen(
  function* makeOwnerChannelConversationEffect() {
    const { database } = yield* AgentStorage;

    const latestOwnerSentAtIn = (
      channel: ChannelName,
      conversationId: string
    ) =>
      database
        .select({
          latestOwnerSentAt: ownerChannelConversations.latestOwnerSentAt,
        })
        .from(ownerChannelConversations)
        .where(inConversation(channel, conversationId))
        .pipe(Effect.map((rows) => rows.at(0)?.latestOwnerSentAt ?? null));

    const remember = Effect.fnUntraced(function* remember(
      message: OwnerMessage
    ) {
      const latestSentAt = yield* latestOwnerSentAtIn(
        message.channel,
        message.conversationId
      );
      const arrivedLate = sentBefore(message.sentAt, latestSentAt);
      const conversation = {
        conversationId: message.conversationId,
        recordedAt: DateTime.formatIso(yield* DateTime.now),
        newestMessageId: arrivedLate ? null : message.channelMessageId,
        latestOwnerSentAt: arrivedLate ? latestSentAt : message.sentAt,
      };
      yield* database
        .insert(ownerChannelConversations)
        .values({ channel: message.channel, ...conversation })
        .onConflictDoUpdate({
          target: ownerChannelConversations.channel,
          set: conversation,
        });
    });

    const recordSent = (
      channel: ChannelName,
      conversationId: string,
      channelMessageId: string | undefined
    ) =>
      database
        .update(ownerChannelConversations)
        .set({ newestMessageId: channelMessageId ?? null })
        .where(inConversation(channel, conversationId))
        .pipe(Effect.asVoid);

    const isNewestMessage = (
      channel: ChannelName,
      conversationId: string,
      channelMessageId: string
    ) =>
      database
        .select({ newestMessageId: ownerChannelConversations.newestMessageId })
        .from(ownerChannelConversations)
        .where(inConversation(channel, conversationId))
        .pipe(
          Effect.map((rows) => rows.at(0)?.newestMessageId === channelMessageId)
        );

    const of = (channel: ChannelName) =>
      database
        .select({
          channel: ownerChannelConversations.channel,
          conversationId: ownerChannelConversations.conversationId,
        })
        .from(ownerChannelConversations)
        .where(eq(ownerChannelConversations.channel, channel))
        .pipe(
          Effect.map((rows): OwnerChannelConversationRecord | undefined =>
            rows.at(0)
          )
        );

    const channelsWithConversation = database
      .select({ channel: ownerChannelConversations.channel })
      .from(ownerChannelConversations)
      .pipe(
        Effect.map(
          (rows): ReadonlySet<ChannelName> =>
            new Set(rows.map(({ channel }) => channel))
        )
      );

    return {
      remember,
      recordSent,
      isNewestMessage,
      of,
      channelsWithConversation,
    };
  }
);

export class OwnerChannelConversation extends Context.Service<
  OwnerChannelConversation,
  Effect.Success<typeof makeOwnerChannelConversation>
>()("OwnerChannelConversation") {
  static readonly layer = Layer.effect(
    OwnerChannelConversation,
    makeOwnerChannelConversation
  );
}
