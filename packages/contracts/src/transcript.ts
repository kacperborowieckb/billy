import { Schema } from "effect";

import { BillyPageIdSchema } from "./billy-page.ts";
import { OwnerProofEdgePathSchema } from "./owner-proof.ts";

export const transcriptPageSize = 30;

export const ownerTextMaxLength = 4096;

export const quoteExcerptMaxLength = 200;

const channelMessageIdMaxLength = 64;

const uuidV7Pattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

export const ClientMessageIdSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(uuidV7Pattern)),
  Schema.brand("ClientMessageId")
);

export type ClientMessageId = typeof ClientMessageIdSchema.Type;

const uuidV7RandomBytes = 10;

const hexOf = (bytes: readonly number[]) =>
  bytes.map((byte) => byte.toString(16).padStart(2, "0")).join("");

const millisBytesOf = (unixMillis: number) =>
  Array.from(
    { length: 6 },
    (_, index) => Math.floor(unixMillis / 2 ** (8 * (5 - index))) % 256
  );

export const clientMessageIdOf = (
  unixMillis: number,
  random: Uint8Array
): ClientMessageId => {
  if (random.length < uuidV7RandomBytes) {
    throw new RangeError(`A UUID v7 needs ${uuidV7RandomBytes} random bytes`);
  }
  const [r0 = 0, r1 = 0, r2 = 0, ...rest] = random;
  const bytes = [
    ...millisBytesOf(unixMillis),
    0x70 + (r0 % 16),
    r1,
    0x80 + (r2 % 64),
    ...rest.slice(0, 7),
  ];
  const hex = hexOf(bytes);
  return ClientMessageIdSchema.make(
    `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  );
};

export const TranscriptCursorSchema = Schema.Int.pipe(
  Schema.check(Schema.isGreaterThanOrEqualTo(1)),
  Schema.brand("TranscriptCursor")
);

export type TranscriptCursor = typeof TranscriptCursorSchema.Type;

export const TranscriptChannelSchema = Schema.Literals(["telegram", "app"]);

export type TranscriptChannel = typeof TranscriptChannelSchema.Type;

export const OwnerTextSchema = Schema.String.pipe(
  Schema.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(ownerTextMaxLength),
    Schema.isPattern(/\S/u)
  )
);

export const ChannelMessageIdSchema = Schema.String.pipe(
  Schema.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(channelMessageIdMaxLength)
  )
);

export const QuotedMessageSchema = Schema.Struct({
  from: Schema.Literals(["Owner", "Billy"]),
  excerpt: Schema.String,
});

export type QuotedMessage = typeof QuotedMessageSchema.Type;

export const RepliedToSchema = Schema.Struct({
  channelMessageId: Schema.String,
  quoted: Schema.optionalKey(QuotedMessageSchema),
});

export type RepliedTo = typeof RepliedToSchema.Type;

const itemFields = {
  itemId: Schema.String,
  cursor: TranscriptCursorSchema,
  channel: TranscriptChannelSchema,
  recordedAt: Schema.String,
};

export const ShownFileSchema = Schema.Struct({
  fileId: Schema.String,
  kind: Schema.Literals(["photo", "pdf", "voice"]),
  name: Schema.String,
});

export type ShownFile = typeof ShownFileSchema.Type;

export const OwnerTextItemSchema = Schema.TaggedStruct("OwnerText", {
  ...itemFields,
  channelMessageId: Schema.String,
  text: Schema.String,
  repliedTo: Schema.optionalKey(RepliedToSchema),
  file: Schema.optionalKey(ShownFileSchema),
});

export const ShownUndoButtonSchema = Schema.Struct({
  receiptItemId: Schema.String,
  label: Schema.String,
  watchedJobId: Schema.optionalKey(Schema.String),
});

export type ShownUndoButton = typeof ShownUndoButtonSchema.Type;

export const ShownUndoButtonsSchema = Schema.Array(ShownUndoButtonSchema);

export const BillyTextItemSchema = Schema.TaggedStruct("BillyText", {
  ...itemFields,
  channelMessageId: Schema.String,
  text: Schema.String,
  repliedTo: Schema.optionalKey(RepliedToSchema),
  undoButtons: Schema.optionalKey(ShownUndoButtonsSchema),
  pageId: Schema.optionalKey(BillyPageIdSchema),
});

export const BillyTextEditedItemSchema = Schema.TaggedStruct(
  "BillyTextEdited",
  {
    ...itemFields,
    editsItemId: Schema.String,
    text: Schema.String,
    undoButtons: ShownUndoButtonsSchema,
  }
);

export const BillyDocumentItemSchema = Schema.TaggedStruct("BillyDocument", {
  ...itemFields,
  channelMessageId: Schema.String,
  filename: Schema.String,
  caption: Schema.optionalKey(Schema.String),
  pageId: Schema.optionalKey(BillyPageIdSchema),
});

export const BillyReactionItemSchema = Schema.TaggedStruct("BillyReaction", {
  ...itemFields,
  reactsToChannelMessageId: Schema.String,
  emoji: Schema.String,
});

export const BillyOwnerProofLinkItemSchema = Schema.TaggedStruct(
  "BillyOwnerProofLink",
  {
    ...itemFields,
    channelMessageId: Schema.String,
    label: Schema.String,
    edgePath: OwnerProofEdgePathSchema,
  }
);

const ShownServerQuestionSchema = Schema.Struct({
  line: Schema.String,
  choiceLabels: Schema.Array(Schema.String),
});

const ShownProposalSchema = Schema.Struct({
  choiceLabels: Schema.Array(Schema.String),
  offersReject: Schema.Boolean,
  offersDetails: Schema.Boolean,
});

const ShownBatchLineSchema = Schema.Struct({
  header: Schema.optionalKey(Schema.String),
  text: Schema.String,
});

export type ShownBatchLine = typeof ShownBatchLineSchema.Type;

export const ShownApprovalSchema = Schema.Struct({
  pendingApprovalId: Schema.String,
  summary: Schema.String,
  codeSummary: Schema.optionalKey(Schema.String),
  answerLabels: Schema.optionalKey(
    Schema.Struct({ approve: Schema.String, reject: Schema.String })
  ),
  alwaysFor: Schema.optionalKey(Schema.String),
  reviewerReason: Schema.optionalKey(Schema.String),
  serverQuestion: Schema.optionalKey(ShownServerQuestionSchema),
  proposal: Schema.optionalKey(ShownProposalSchema),
  isBatch: Schema.optionalKey(Schema.Literal(true)),
  batchLines: Schema.optionalKey(Schema.Array(ShownBatchLineSchema)),
  status: Schema.optionalKey(Schema.String),
});

export type ShownApproval = typeof ShownApprovalSchema.Type;

export const ShownApprovalsSchema = Schema.Array(ShownApprovalSchema);

export const BillyApprovalsItemSchema = Schema.TaggedStruct("BillyApprovals", {
  ...itemFields,
  approvals: ShownApprovalsSchema,
});

export const ApprovalsEditedItemSchema = Schema.TaggedStruct(
  "ApprovalsEdited",
  {
    ...itemFields,
    editsItemId: Schema.String,
    approvals: ShownApprovalsSchema,
  }
);

export const TranscriptItemSchema = Schema.Union([
  OwnerTextItemSchema,
  BillyTextItemSchema,
  BillyReactionItemSchema,
  BillyOwnerProofLinkItemSchema,
  BillyDocumentItemSchema,
  BillyApprovalsItemSchema,
  ApprovalsEditedItemSchema,
  BillyTextEditedItemSchema,
]);

export type TranscriptItem = typeof TranscriptItemSchema.Type;

export const SendTextFrameSchema = Schema.TaggedStruct("SendText", {
  clientMessageId: ClientMessageIdSchema,
  text: OwnerTextSchema,
  repliedToChannelMessageId: Schema.optionalKey(ChannelMessageIdSchema),
});

export type SendTextFrame = typeof SendTextFrameSchema.Type;

export const ReadNewestFrameSchema = Schema.TaggedStruct("ReadNewest", {});

export const ReadBeforeFrameSchema = Schema.TaggedStruct("ReadBefore", {
  cursor: TranscriptCursorSchema,
});

export const ReadAfterFrameSchema = Schema.TaggedStruct("ReadAfter", {
  cursor: TranscriptCursorSchema,
});

export const PageReadSchema = Schema.Union([
  ReadNewestFrameSchema,
  ReadBeforeFrameSchema,
  ReadAfterFrameSchema,
]);

export type PageRead = typeof PageReadSchema.Type;

export const TextStoredFrameSchema = Schema.TaggedStruct("TextStored", {
  clientMessageId: ClientMessageIdSchema,
});

export const TranscriptRevisionSchema = Schema.String.pipe(
  Schema.check(Schema.isMinLength(1)),
  Schema.brand("TranscriptRevision")
);

export type TranscriptRevision = typeof TranscriptRevisionSchema.Type;

export const TranscriptChangedFrameSchema = Schema.TaggedStruct(
  "TranscriptChanged",
  { transcriptRevision: Schema.optionalKey(TranscriptRevisionSchema) }
);

export type TranscriptChangedFrame = typeof TranscriptChangedFrameSchema.Type;

export const TypingFrameSchema = Schema.TaggedStruct("Typing", {
  afterCursor: Schema.optionalKey(TranscriptCursorSchema),
});

export const PageFrameSchema = Schema.TaggedStruct("Page", {
  read: PageReadSchema,
  items: Schema.Array(TranscriptItemSchema),
  hasMore: Schema.Boolean,
});

export type PageFrame = typeof PageFrameSchema.Type;

export const ReadDocumentFrameSchema = Schema.TaggedStruct("ReadDocument", {
  itemId: Schema.String,
});

export type ReadDocumentFrame = typeof ReadDocumentFrameSchema.Type;

export const DocumentFrameSchema = Schema.TaggedStruct("Document", {
  itemId: Schema.String,
  filename: Schema.String,
  text: Schema.String,
  base64: Schema.optionalKey(Schema.String),
});

export type DocumentFrame = typeof DocumentFrameSchema.Type;

export const NoDocumentFrameSchema = Schema.TaggedStruct("NoDocument", {
  itemId: Schema.String,
});
