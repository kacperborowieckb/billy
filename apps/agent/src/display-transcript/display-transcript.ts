import { OwnerProofEdgePathSchema } from "@repo/contracts/owner-proof";
import type { OwnerProofEdgePath } from "@repo/contracts/owner-proof";
import {
  quoteExcerptMaxLength,
  transcriptPageSize,
  TranscriptCursorSchema,
} from "@repo/contracts/transcript";
import type {
  PageRead,
  QuotedMessage,
  RepliedTo,
  TranscriptItem,
} from "@repo/contracts/transcript";
import { and, asc, desc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option } from "effect";

import type { ChannelName } from "../channels/channel-name.ts";
import type { OwnerMessage } from "../event.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { displayTranscriptItems } from "./display-transcript-schema.ts";

type ItemRow = Omit<typeof displayTranscriptItems.$inferSelect, "text"> & {
  readonly text: string;
};

interface NewItem {
  readonly kind: ItemRow["kind"];
  readonly channel: ChannelName;
  readonly channelMessageId?: string;
  readonly text: string;
  readonly edgePath?: OwnerProofEdgePath;
  readonly repliedToChannelMessageId?: string | undefined;
  readonly filename?: string;
}

export interface ShownOwnerProofLink {
  readonly label: string;
  readonly edgePath: OwnerProofEdgePath;
  readonly channelMessageId?: string;
}

export interface BillyTextPlace {
  readonly channelMessageId?: string;
  readonly repliedToChannelMessageId?: string | undefined;
}

export interface StoredDocument {
  readonly itemId: string;
  readonly filename: string;
  readonly text: string;
}

const items = displayTranscriptItems;

const quotableKinds: readonly ItemRow["kind"][] = [
  "OwnerText",
  "BillyText",
  "BillyDocument",
  "BillyOwnerProofLink",
];

const listedColumns = {
  cursor: items.cursor,
  itemId: items.itemId,
  kind: items.kind,
  channel: items.channel,
  channelMessageId: items.channelMessageId,
  text: sql<string>`CASE WHEN ${items.kind} = 'BillyDocument' THEN '' ELSE ${items.text} END`,
  repliedToChannelMessageId: items.repliedToChannelMessageId,
  filename: items.filename,
  edgePath: items.edgePath,
  eventId: items.eventId,
  recordedAt: items.recordedAt,
};

const quoteKeyOf = (channel: string, channelMessageId: string) =>
  JSON.stringify([channel, channelMessageId]);

type Quotes = ReadonlyMap<string, QuotedMessage>;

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

const repliedToOf = (
  row: ItemRow,
  quotes: Quotes
): { readonly repliedTo?: RepliedTo } => {
  if (row.repliedToChannelMessageId === null) {
    return {};
  }
  const quoted = quotes.get(
    quoteKeyOf(row.channel, row.repliedToChannelMessageId)
  );
  return {
    repliedTo: {
      channelMessageId: row.repliedToChannelMessageId,
      ...(quoted === undefined ? {} : { quoted }),
    },
  };
};

const itemOf = (row: ItemRow, quotes: Quotes): TranscriptItem => {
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
        ...repliedToOf(row, quotes),
      };
    }
    case "BillyDocument": {
      return {
        _tag: row.kind,
        ...fields,
        channelMessageId: row.channelMessageId,
        filename: row.filename ?? "",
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

const quotedOf = (row: {
  readonly kind: ItemRow["kind"];
  readonly excerpt: string;
  readonly filename: string | null;
}): QuotedMessage => ({
  from: row.kind === "OwnerText" ? "Owner" : "Billy",
  excerpt: row.kind === "BillyDocument" ? (row.filename ?? "") : row.excerpt,
});

const makeDisplayTranscript = Effect.gen(
  function* makeDisplayTranscriptEffect() {
    const { database } = yield* AgentStorage;
    const pageQueryLimit = transcriptPageSize + 1;

    const quotesOf = (rows: readonly ItemRow[]) => {
      const repliedToIds = [
        ...new Set(
          rows.flatMap(({ repliedToChannelMessageId }) =>
            repliedToChannelMessageId === null
              ? []
              : [repliedToChannelMessageId]
          )
        ),
      ];
      return repliedToIds.length === 0
        ? Effect.succeed(new Map<string, QuotedMessage>())
        : database
            .select({
              kind: items.kind,
              channel: items.channel,
              channelMessageId: items.channelMessageId,
              excerpt: sql<string>`substr(${items.text}, 1, ${quoteExcerptMaxLength})`,
              filename: items.filename,
            })
            .from(items)
            .where(
              and(
                inArray(items.channelMessageId, repliedToIds),
                inArray(items.kind, quotableKinds)
              )
            )
            .pipe(
              Effect.map(
                (quoted) =>
                  new Map(
                    quoted.map((row) => [
                      quoteKeyOf(row.channel, row.channelMessageId),
                      quotedOf(row),
                    ])
                  )
              )
            );
    };

    const withQuotes = (rows: readonly ItemRow[]) =>
      quotesOf(rows).pipe(
        Effect.map((quotes) => rows.map((row) => itemOf(row, quotes)))
      );

    const pageOf = (rows: readonly ItemRow[], newestFirst: boolean) => {
      const kept = rows.slice(0, transcriptPageSize);
      return withQuotes(newestFirst ? kept.toReversed() : kept).pipe(
        Effect.map((pageItems) => ({
          items: pageItems,
          hasMore: rows.length > transcriptPageSize,
        }))
      );
    };

    const append = Effect.fnUntraced(function* append(
      item: NewItem,
      eventId?: string
    ) {
      const itemId = crypto.randomUUID();
      const [row] = yield* database
        .insert(displayTranscriptItems)
        .values({
          ...item,
          repliedToChannelMessageId: item.repliedToChannelMessageId ?? null,
          itemId,
          channelMessageId: item.channelMessageId ?? itemId,
          eventId: eventId ?? Option.getOrNull(yield* TranscriptTurnEvent),
          recordedAt: DateTime.formatIso(yield* DateTime.now),
        })
        .returning(listedColumns);
      if (row === undefined) {
        return yield* Effect.die(
          new Error("The Display transcript returned no stored item")
        );
      }
      const [stored] = yield* withQuotes([row]);
      return stored ?? (yield* Effect.die(new Error("The item was lost")));
    });

    const appendOwnerText = (message: OwnerMessage, eventId: string) =>
      append(
        {
          kind: "OwnerText",
          channel: message.channel,
          channelMessageId: message.channelMessageId,
          text: message.text,
          repliedToChannelMessageId: message.repliedToChannelMessageId,
        },
        eventId
      );

    const appendBillyText = (
      channel: ChannelName,
      text: string,
      place: BillyTextPlace = {}
    ) =>
      append({
        kind: "BillyText",
        channel,
        text,
        ...place,
      });

    const appendBillyDocument = (
      channel: ChannelName,
      document: { readonly filename: string; readonly text: string },
      channelMessageId?: string
    ) =>
      append({
        kind: "BillyDocument",
        channel,
        filename: document.filename,
        text: document.text,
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
        .select(listedColumns)
        .from(items)
        .where(before === undefined ? undefined : lt(items.cursor, before))
        .orderBy(desc(items.cursor))
        .limit(pageQueryLimit)
        .pipe(Effect.flatMap((rows) => pageOf(rows, true)));

    const newerPage = (after: number) =>
      database
        .select(listedColumns)
        .from(items)
        .where(gt(items.cursor, after))
        .orderBy(asc(items.cursor))
        .limit(pageQueryLimit)
        .pipe(Effect.flatMap((rows) => pageOf(rows, false)));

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

    const document = (itemId: string) =>
      database
        .select({
          itemId: items.itemId,
          filename: items.filename,
          text: items.text,
        })
        .from(items)
        .where(and(eq(items.itemId, itemId), eq(items.kind, "BillyDocument")))
        .limit(1)
        .pipe(
          Effect.map((rows) =>
            Option.flatMap(
              Option.fromUndefinedOr(rows.at(0)),
              ({ filename, text }): Option.Option<StoredDocument> =>
                filename === null
                  ? Option.none()
                  : Option.some({ itemId, filename, text })
            )
          )
        );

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
      appendBillyDocument,
      page,
      document,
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
