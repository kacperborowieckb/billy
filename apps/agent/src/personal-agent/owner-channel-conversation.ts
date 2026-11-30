import { and, eq } from "drizzle-orm";
import { Context, DateTime, Effect, Layer } from "effect";

import type { OwnerMessage } from "../event.ts";
import { AgentStorage } from "./agent-storage.ts";
import { ownerChannelConversations } from "./storage-schema.ts";

const onlySlot = 0;

export interface OwnerChannelConversationRecord {
  readonly channel: OwnerMessage["channel"];
  readonly conversationId: string;
}

const makeOwnerChannelConversation = Effect.gen(
  function* makeOwnerChannelConversationEffect() {
    const { database } = yield* AgentStorage;

    const remember = Effect.fnUntraced(function* remember(
      message: OwnerMessage
    ) {
      const conversation = {
        channel: message.channel,
        conversationId: message.conversationId,
        recordedAt: DateTime.formatIso(yield* DateTime.now),
        newestMessageId: message.channelMessageId,
      };
      yield* database
        .insert(ownerChannelConversations)
        .values({ slot: onlySlot, ...conversation })
        .onConflictDoUpdate({
          target: ownerChannelConversations.slot,
          set: conversation,
        });
    });

    const recordSent = (
      conversationId: string,
      channelMessageId: string | undefined
    ) =>
      database
        .update(ownerChannelConversations)
        .set({ newestMessageId: channelMessageId ?? null })
        .where(
          and(
            eq(ownerChannelConversations.slot, onlySlot),
            eq(ownerChannelConversations.conversationId, conversationId)
          )
        )
        .pipe(Effect.asVoid);

    const isNewestMessage = (
      conversationId: string,
      channelMessageId: string
    ) =>
      database
        .select({ newestMessageId: ownerChannelConversations.newestMessageId })
        .from(ownerChannelConversations)
        .where(
          and(
            eq(ownerChannelConversations.slot, onlySlot),
            eq(ownerChannelConversations.conversationId, conversationId)
          )
        )
        .pipe(
          Effect.map((rows) => rows.at(0)?.newestMessageId === channelMessageId)
        );

    const current = database
      .select({
        channel: ownerChannelConversations.channel,
        conversationId: ownerChannelConversations.conversationId,
      })
      .from(ownerChannelConversations)
      .where(eq(ownerChannelConversations.slot, onlySlot))
      .pipe(
        Effect.map((rows): OwnerChannelConversationRecord | undefined =>
          rows.at(0)
        )
      );

    return { remember, recordSent, isNewestMessage, current };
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
