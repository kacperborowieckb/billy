import { Schema } from "effect";

const sentMessageFields = {
  sentAt: Schema.String,
  current: Schema.Boolean,
};

export const ReviewedMessageSchema = Schema.Union([
  Schema.Struct({ ...sentMessageFields, text: Schema.String }),
  Schema.Struct({ ...sentMessageFields, forwarded: Schema.Literal(true) }),
]);

export type ReviewedMessage = typeof ReviewedMessageSchema.Type;

export const ChangeOwnerMessageSchema = Schema.Union([
  Schema.Struct({ sentAt: Schema.String, text: Schema.String }),
  Schema.Struct({ sentAt: Schema.String, forwarded: Schema.Literal(true) }),
]);

export const ReversedChangeSchema = Schema.Struct({
  tool: Schema.String,
  change: Schema.String,
  undo: Schema.String,
  madeAt: Schema.String,
  ownerMessagesOfThatTurn: Schema.Array(ChangeOwnerMessageSchema),
});

export type ReversedChange = typeof ReversedChangeSchema.Type;

export const ReviewRequestSchema = Schema.Struct({
  currentTime: Schema.String,
  ownerMessages: Schema.Array(ReviewedMessageSchema),
  plannedCall: Schema.Struct({
    tool: Schema.String,
    input: Schema.Unknown,
    buttonName: Schema.optionalKey(Schema.String),
  }),
  reversedChange: Schema.optionalKey(ReversedChangeSchema),
});

export type ReviewRequest = typeof ReviewRequestSchema.Type;

export const holdsOwnerWords = ({ ownerMessages }: ReviewRequest) =>
  ownerMessages.some((message) => "text" in message);

export const FocusReviewRequestSchema = Schema.Struct({
  currentTime: Schema.String,
  ownerMessages: Schema.Array(ReviewedMessageSchema),
  linkedOpenLoopCount: Schema.Number,
  focus: Schema.String,
});

export type FocusReviewRequest = typeof FocusReviewRequestSchema.Type;
