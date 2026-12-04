import { OwnerProofEdgePathSchema } from "@repo/contracts/owner-proof";
import type { OwnerProofEdgePath } from "@repo/contracts/owner-proof";
import {
  transcriptPageSize,
  TranscriptCursorSchema,
} from "@repo/contracts/transcript";
import type { PageRead, TranscriptItem } from "@repo/contracts/transcript";
import { and, asc, desc, eq, gt, lt } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option } from "effect";

import type { ChannelName } from "../channels/channel-name.ts";
import type { OwnerMessage } from "../event.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { displayTranscriptItems } from "./display-transcript-schema.ts";

type ItemRow = typeof displayTranscriptItems.$inferSelect;

interface NewItem {
  readonly kind: ItemRow["kind"];
  readonly channel: ChannelName;
  readonly channelMessageId?: string;
  readonly text: string;
  readonly edgePath?: OwnerProofEdgePath;
}

export interface ShownOwnerProofLink {
  readonly label: string;
  readonly edgePath: OwnerProofEdgePath;
  readonly channelMessageId?: string;
}

export const TranscriptTurnEvent = Context.Reference<Option.Option<string>>(
  "DisplayTranscript/TranscriptTurnEvent",
  { defaultValue: Option.none }
);

export const inTranscriptTurn =
  (eventId: string) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      Effect.provideService(TranscriptTurnEvent, Option.some(eventId))
    );

const itemOf = (row: ItemRow): TranscriptItem => {
  const fields = {
    itemId: row.itemId,
    cursor: TranscriptCursorSchema.make(row.cursor),
    channel: row.channel,
    recordedAt: row.recordedAt,
  };
  switch (row.kind) {
    case "OwnerText":
    case "BillyText": {
      return {
        _tag: row.kind,
        ...fields,
        channelMessageId: row.channelMessageId,
        text: row.text,
      };
    }
    case "BillyReaction": {
      return {
        _tag: row.kind,
        ...fields,
        reactsToChannelMessageId: row.channelMessageId,
        emoji: row.text,
      };
    }
    case "BillyOwnerProofLink": {
      return {
        _tag: row.kind,
        ...fields,
        channelMessageId: row.channelMessageId,
        label: row.text,
        edgePath: OwnerProofEdgePathSchema.make(row.edgePath ?? ""),
      };
    }
    default: {
      return row.kind satisfies never;
    }
  }
};

export interface TranscriptPage {
  readonly items: readonly TranscriptItem[];
  readonly hasMore: boolean;
}

const pageOf = (rows: readonly ItemRow[], newestFirst: boolean) => {
  const kept = rows.slice(0, transcriptPageSize);
  return {
    items: (newestFirst ? kept.toReversed() : kept).map(itemOf),
    hasMore: rows.length > transcriptPageSize,
  };
};

const makeDisplayTranscript = Effect.gen(
  function* makeDisplayTranscriptEffect() {
    const { database } = yield* AgentStorage;
    const pageQueryLimit = transcriptPageSize + 1;

    const append = Effect.fnUntraced(function* append(
      item: NewItem,
      eventId?: string
    ) {
      const itemId = crypto.randomUUID();
      const [row] = yield* database
        .insert(displayTranscriptItems)
        .values({
          ...item,
          itemId,
          channelMessageId: item.channelMessageId ?? itemId,
          eventId: eventId ?? Option.getOrNull(yield* TranscriptTurnEvent),
          recordedAt: DateTime.formatIso(yield* DateTime.now),
        })
        .returning();
      if (row === undefined) {
        return yield* Effect.die(
          new Error("The Display transcript returned no stored item")
        );
      }
      return itemOf(row);
    });

    const appendOwnerText = (message: OwnerMessage, eventId: string) =>
      append(
        {
          kind: "OwnerText",
          channel: message.channel,
          channelMessageId: message.channelMessageId,
          text: message.text,
        },
        eventId
      );

    const appendBillyText = (
      channel: ChannelName,
      text: string,
      channelMessageId?: string
    ) =>
      append({
        kind: "BillyText",
        channel,
        text,
        ...(channelMessageId === undefined ? {} : { channelMessageId }),
      });

    const appendBillyReaction = (
      channel: ChannelName,
      reactsToChannelMessageId: string,
      emoji: string
    ) =>
      append({
        kind: "BillyReaction",
        channel,
        channelMessageId: reactsToChannelMessageId,
        text: emoji,
      });

    const appendOwnerProofLink = (
      channel: ChannelName,
      link: ShownOwnerProofLink
    ) =>
      append({
        kind: "BillyOwnerProofLink",
        channel,
        text: link.label,
        edgePath: link.edgePath,
        ...(link.channelMessageId === undefined
          ? {}
          : { channelMessageId: link.channelMessageId }),
      });

    const olderPage = (before?: number) =>
      database
        .select()
        .from(displayTranscriptItems)
        .where(
          before === undefined
            ? undefined
            : lt(displayTranscriptItems.cursor, before)
        )
        .orderBy(desc(displayTranscriptItems.cursor))
        .limit(pageQueryLimit)
        .pipe(Effect.map((rows) => pageOf(rows, true)));

    const newerPage = (after: number) =>
      database
        .select()
        .from(displayTranscriptItems)
        .where(gt(displayTranscriptItems.cursor, after))
        .orderBy(asc(displayTranscriptItems.cursor))
        .limit(pageQueryLimit)
        .pipe(Effect.map((rows) => pageOf(rows, false)));

    const page = (read: PageRead) => {
      switch (read._tag) {
        case "ReadNewest": {
          return olderPage();
        }
        case "ReadBefore": {
          return olderPage(read.cursor);
        }
        case "ReadAfter": {
          return newerPage(read.cursor);
        }
        default: {
          return read satisfies never;
        }
      }
    };

    const appTextOfTurn = (eventId: string) =>
      database
        .select()
        .from(displayTranscriptItems)
        .where(
          and(
            eq(displayTranscriptItems.eventId, eventId),
            eq(displayTranscriptItems.channel, "app"),
            eq(displayTranscriptItems.kind, "BillyText")
          )
        )
        .orderBy(desc(displayTranscriptItems.cursor))
        .limit(1)
        .pipe(Effect.map((rows) => Option.fromUndefinedOr(rows.at(0))));

    const newestCursor = database
      .select({ cursor: displayTranscriptItems.cursor })
      .from(displayTranscriptItems)
      .orderBy(desc(displayTranscriptItems.cursor))
      .limit(1)
      .pipe(
        Effect.map((rows) =>
          Option.map(Option.fromUndefinedOr(rows.at(0)), ({ cursor }) =>
            TranscriptCursorSchema.make(cursor)
          )
        )
      );

    return {
      newestCursor,
      appendOwnerText,
      appendBillyText,
      appendBillyReaction,
      appendOwnerProofLink,
      page,
      appTextOfTurn,
    };
  }
);

export class DisplayTranscript extends Context.Service<
  DisplayTranscript,
  Effect.Success<typeof makeDisplayTranscript>
>()("DisplayTranscript") {
  static readonly layer = Layer.effect(
    DisplayTranscript,
    makeDisplayTranscript
  );
}
