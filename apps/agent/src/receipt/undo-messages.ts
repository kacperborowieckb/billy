import { sql } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Schema } from "effect";

import type { ChannelName } from "../channels/channel-name.ts";
import type { MessageCopy } from "../channels/channel.ts";
import type { UndoOffer } from "../channels/undo-offer.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { undoMessages } from "./undo-message-schema.ts";

const OffersJsonSchema = Schema.fromJsonString(
  Schema.Array(
    Schema.Struct({
      receiptItemId: Schema.String,
      lines: Schema.Array(Schema.String),
      buttonTarget: Schema.optionalKey(Schema.String),
      partOfLine: Schema.optionalKey(Schema.String),
    })
  )
);

const encodeOffers = Schema.encodeSync(OffersJsonSchema);
const decodeOffers = Schema.decodeUnknownSync(OffersJsonSchema);

export interface SentUndoMessage {
  readonly eventId: string;
  readonly conversationIdOf: (channel: ChannelName) => string;
  readonly messages: readonly MessageCopy[];
  readonly text: string;
  readonly offers: readonly UndoOffer[];
}

const makeUndoMessages = Effect.gen(function* makeUndoMessagesEffect() {
  const { database } = yield* AgentStorage;

  const record = Effect.fnUntraced(function* record({
    eventId,
    conversationIdOf,
    messages,
    text,
    offers,
  }: SentUndoMessage) {
    const recordedAt = DateTime.formatIso(yield* DateTime.now);
    yield* Effect.forEach(
      messages,
      ({ channel, channelMessageId }) =>
        database
          .insert(undoMessages)
          .values({
            channel,
            channelMessageId,
            conversationId: conversationIdOf(channel),
            eventId,
            text,
            offers: encodeOffers(offers),
            recordedAt,
          })
          .onConflictDoNothing(),
      { discard: true }
    );
  });

  const offering = (receiptItemId: string) =>
    database
      .select()
      .from(undoMessages)
      .where(
        sql`EXISTS (SELECT 1 FROM json_each(${undoMessages.offers}) WHERE json_extract(value, '$.receiptItemId') = ${receiptItemId})`
      )
      .pipe(
        Effect.map((rows) =>
          rows.map((row) => ({ ...row, offers: decodeOffers(row.offers) }))
        )
      );

  return { record, offering };
});

export class UndoMessages extends Context.Service<
  UndoMessages,
  Effect.Success<typeof makeUndoMessages>
>()("UndoMessages") {
  static readonly layer = Layer.effect(UndoMessages, makeUndoMessages);
}
