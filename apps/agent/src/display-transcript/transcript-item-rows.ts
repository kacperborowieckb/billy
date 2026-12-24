import { OwnerProofEdgePathSchema } from "@repo/contracts/owner-proof";
import {
  ShownApprovalsSchema,
  ShownUndoButtonsSchema,
  TranscriptCursorSchema,
} from "@repo/contracts/transcript";
import type {
  QuotedMessage,
  RepliedTo,
  ShownFile,
  ShownUndoButton,
  TranscriptItem,
} from "@repo/contracts/transcript";
import { sql } from "drizzle-orm";
import { Schema } from "effect";

import { displayTranscriptItems } from "./display-transcript-schema.ts";

export type ItemRow = Omit<
  typeof displayTranscriptItems.$inferSelect,
  "text"
> & {
  readonly text: string;
};

export const items = displayTranscriptItems;

export const quotableKinds: readonly ItemRow["kind"][] = [
  "OwnerText",
  "BillyText",
  "BillyDocument",
  "BillyOwnerProofLink",
];

export const listedColumns = {
  cursor: items.cursor,
  itemId: items.itemId,
  kind: items.kind,
  channel: items.channel,
  channelMessageId: items.channelMessageId,
  text: sql<string>`CASE WHEN ${items.kind} = 'BillyDocument' AND ${items.fileId} IS NULL THEN '' ELSE ${items.text} END`,
  repliedToChannelMessageId: items.repliedToChannelMessageId,
  filename: items.filename,
  edgePath: items.edgePath,
  undoButtons: items.undoButtons,
  eventId: items.eventId,
  fileId: items.fileId,
  pageId: items.pageId,
  recordedAt: items.recordedAt,
};

export const quoteKeyOf = (channel: string, channelMessageId: string) =>
  JSON.stringify([channel, channelMessageId]);

export type Quotes = ReadonlyMap<string, QuotedMessage>;

const ShownApprovalsJsonSchema = Schema.fromJsonString(ShownApprovalsSchema);

export const approvalsText = Schema.encodeSync(ShownApprovalsJsonSchema);

export const approvalsOfText = Schema.decodeUnknownSync(
  ShownApprovalsJsonSchema
);

const UndoButtonsJsonSchema = Schema.fromJsonString(ShownUndoButtonsSchema);

export const undoButtonsText = Schema.encodeSync(UndoButtonsJsonSchema);

const decodeUndoButtons = Schema.decodeUnknownSync(UndoButtonsJsonSchema);

const undoButtonsIn = ({
  undoButtons,
}: ItemRow): readonly ShownUndoButton[] | undefined =>
  undoButtons === null ? undefined : decodeUndoButtons(undoButtons);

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

const shownFileOf = (
  { fileId }: ItemRow,
  shownFiles: ReadonlyMap<string, ShownFile>
): { readonly file?: ShownFile } => {
  const file = fileId === null ? undefined : shownFiles.get(fileId);
  return file === undefined ? {} : { file };
};

const cardPageOf = ({ pageId }: ItemRow): { readonly pageId?: string } =>
  pageId === null ? {} : { pageId };

export const itemOf = (
  row: ItemRow,
  quotes: Quotes,
  shownFiles: ReadonlyMap<string, ShownFile>
): TranscriptItem => {
  const fields = {
    itemId: row.itemId,
    cursor: TranscriptCursorSchema.make(row.cursor),
    channel: row.channel,
    recordedAt: row.recordedAt,
  };
  switch (row.kind) {
    case "OwnerText":
    case "BillyText": {
      const undoButtons = undoButtonsIn(row);
      return {
        ...(undoButtons === undefined ? {} : { undoButtons }),
        _tag: row.kind,
        ...fields,
        channelMessageId: row.channelMessageId,
        text: row.text,
        ...repliedToOf(row, quotes),
        ...shownFileOf(row, shownFiles),
        ...cardPageOf(row),
      };
    }
    case "BillyDocument": {
      return {
        _tag: row.kind,
        ...fields,
        channelMessageId: row.channelMessageId,
        filename: row.filename ?? "",
        ...(row.text === "" ? {} : { caption: row.text }),
        ...cardPageOf(row),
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
    case "BillyApprovals": {
      return {
        _tag: row.kind,
        ...fields,
        approvals: approvalsOfText(row.text),
      };
    }
    case "ApprovalsEdited": {
      return {
        _tag: row.kind,
        ...fields,
        editsItemId: row.channelMessageId,
        approvals: approvalsOfText(row.text),
      };
    }
    case "BillyTextEdited": {
      return {
        _tag: row.kind,
        ...fields,
        editsItemId: row.channelMessageId,
        text: row.text,
        undoButtons: undoButtonsIn(row) ?? [],
      };
    }
    default: {
      return row.kind satisfies never;
    }
  }
};

export const quotedOf = (row: {
  readonly kind: ItemRow["kind"];
  readonly excerpt: string;
  readonly filename: string | null;
}): QuotedMessage => ({
  from: row.kind === "OwnerText" ? "Owner" : "Billy",
  excerpt: row.kind === "BillyDocument" ? (row.filename ?? "") : row.excerpt,
});
