import type { OwnerProofEdgePath } from "@repo/contracts/owner-proof";
import {
  transcriptPageSize,
  TranscriptCursorSchema,
  TranscriptRevisionSchema,
} from "@repo/contracts/transcript";
import type {
  PageRead,
  ShownApproval,
  ShownUndoButton,
  TranscriptItem,
} from "@repo/contracts/transcript";
import { and, asc, desc, eq, gt, inArray, lt } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option } from "effect";

import type { ChannelName } from "../channels/channel-name.ts";
import type { OwnerMessage } from "../event.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import {
  displayTranscriptItems,
  displayTranscriptRevision,
} from "./display-transcript-schema.ts";
import {
  approvalsText,
  items,
  listedColumns,
  undoButtonsText,
} from "./transcript-item-rows.ts";
import type { ItemRow } from "./transcript-item-rows.ts";
import { withReferencesIn } from "./transcript-references.ts";

interface NewItem {
  readonly kind: ItemRow["kind"];
  readonly channel: ChannelName;
  readonly channelMessageId?: string;
  readonly text: string;
  readonly edgePath?: OwnerProofEdgePath;
  readonly repliedToChannelMessageId?: string | undefined;
  readonly filename?: string;
  readonly undoButtons?: string;
  readonly fileId?: string | undefined;
}

export interface ShownOwnerProofLink {
  readonly label: string;
  readonly edgePath: OwnerProofEdgePath;
  readonly channelMessageId?: string;
}

export interface BillyTextPlace {
  readonly channelMessageId?: string;
  readonly repliedToChannelMessageId?: string | undefined;
  readonly undoButtons?: readonly ShownUndoButton[] | undefined;
}

export interface ShownText {
  readonly text: string;
  readonly undoButtons?: readonly ShownUndoButton[] | undefined;
}

interface ItemEdit {
  readonly itemId: string;
  readonly kind: ItemRow["kind"];
  readonly editedAs: ItemRow["kind"];
  readonly content: Pick<NewItem, "text" | "undoButtons">;
}

export interface StoredDocument {
  readonly itemId: string;
  readonly filename: string;
  readonly text: string;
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

const revisionSlot = 0;

const raiseTranscriptRevision = (
  database: AgentStorage["Service"]["database"],
  revision: string
) =>
  Effect.flatMap(DateTime.now, (now) =>
    database
      .insert(displayTranscriptRevision)
      .values({
        slot: revisionSlot,
        revision,
        raisedAt: DateTime.formatIso(now),
      })
      .onConflictDoUpdate({
        target: displayTranscriptRevision.slot,
        set: { revision, raisedAt: DateTime.formatIso(now) },
      })
  );

export const raiseRevisionWhenItemsDeleted = (
  database: AgentStorage["Service"]["database"],
  revision: string,
  deletions: readonly { readonly store: string; readonly rows: number }[]
) =>
  deletions.some(
    ({ store, rows }) => store === "display_transcript_items" && rows > 0
  )
    ? raiseTranscriptRevision(database, revision)
    : Effect.void;

export interface TranscriptPage {
  readonly items: readonly TranscriptItem[];
  readonly hasMore: boolean;
}

const makeDisplayTranscript = Effect.gen(
  function* makeDisplayTranscriptEffect() {
    const { database } = yield* AgentStorage;
    const pageQueryLimit = transcriptPageSize + 1;

    const withReferences = withReferencesIn(database);

    const pageOf = (rows: readonly ItemRow[], newestFirst: boolean) => {
      const kept = rows.slice(0, transcriptPageSize);
      return withReferences(newestFirst ? kept.toReversed() : kept).pipe(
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
      const [stored] = yield* withReferences([row]);
      return stored ?? (yield* Effect.die(new Error("The item was lost")));
    });

    const appendOwnerText = (
      message: OwnerMessage,
      eventId: string,
      fileId?: string
    ) =>
      append(
        {
          kind: "OwnerText",
          channel: message.channel,
          channelMessageId: message.channelMessageId,
          text: message.text,
          repliedToChannelMessageId: message.repliedToChannelMessageId,
          fileId,
        },
        eventId
      );

    const appendBillyText = (
      channel: ChannelName,
      text: string,
      { undoButtons, ...place }: BillyTextPlace = {}
    ) =>
      append({
        kind: "BillyText",
        channel,
        text,
        ...place,
        ...(undoButtons === undefined
          ? {}
          : { undoButtons: undoButtonsText(undoButtons) }),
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

    const appendBillyApprovals = (
      channel: ChannelName,
      { text, undoButtons }: ShownText,
      approvals: readonly ShownApproval[]
    ) =>
      database.transaction(() =>
        Effect.gen(function* appendBillyApprovalsEffect() {
          const textItem =
            text.trim().length === 0
              ? Option.none()
              : Option.some(
                  yield* appendBillyText(channel, text, { undoButtons })
                );
          const approvalsItem = yield* append({
            kind: "BillyApprovals",
            channel,
            text: approvalsText(approvals),
          });
          return { textItem, approvalsItem };
        })
      );

    const editItem = ({ itemId, kind, editedAs, content }: ItemEdit) =>
      database.transaction(() =>
        Effect.gen(function* editItemEffect() {
          const [edited] = yield* database
            .update(displayTranscriptItems)
            .set(content)
            .where(
              and(
                eq(displayTranscriptItems.itemId, itemId),
                eq(displayTranscriptItems.kind, kind)
              )
            )
            .returning();
          if (edited === undefined) {
            return Option.none<TranscriptItem>();
          }
          return Option.some(
            yield* append({
              kind: editedAs,
              channel: edited.channel,
              channelMessageId: itemId,
              ...content,
            })
          );
        })
      );

    const editBillyText = (
      itemId: string,
      text: string,
      buttons: readonly ShownUndoButton[]
    ) =>
      editItem({
        itemId,
        kind: "BillyText",
        editedAs: "BillyTextEdited",
        content: { text, undoButtons: undoButtonsText(buttons) },
      });

    const editBillyApprovals = (
      itemId: string,
      approvals: readonly ShownApproval[]
    ) =>
      editItem({
        itemId,
        kind: "BillyApprovals",
        editedAs: "ApprovalsEdited",
        content: { text: approvalsText(approvals) },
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

    const appSendOfTurn = (eventId: string) =>
      database
        .select(listedColumns)
        .from(items)
        .where(
          and(
            eq(items.eventId, eventId),
            eq(items.channel, "app"),
            inArray(items.kind, ["BillyText", "BillyApprovals"])
          )
        )
        .orderBy(desc(items.cursor))
        .limit(1)
        .pipe(
          Effect.flatMap(withReferences),
          Effect.map((found) => Option.fromUndefinedOr(found.at(0)))
        );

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

    const revision = database
      .select({ revision: displayTranscriptRevision.revision })
      .from(displayTranscriptRevision)
      .where(eq(displayTranscriptRevision.slot, revisionSlot))
      .pipe(
        Effect.map((rows) =>
          Option.map(
            Option.fromUndefinedOr(rows.at(0)),
            ({ revision: raised }) => TranscriptRevisionSchema.make(raised)
          )
        )
      );

    return {
      newestCursor,
      revision,
      appendOwnerText,
      appendBillyText,
      appendBillyReaction,
      appendOwnerProofLink,
      appendBillyDocument,
      appendBillyApprovals,
      editBillyApprovals,
      editBillyText,
      page,
      document,
      appSendOfTurn,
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
