import { Schema } from "effect";

import { ClientMessageIdSchema } from "./transcript.ts";

export const approvalAnswers = [
  "approve",
  "always",
  "reject",
  "choose",
  "decline",
] as const;

export const approvalButtonLabels = {
  approve: "Approve",
  alwaysFor: "Always for",
  reject: "Reject",
  details: "Details",
  decline: "Decline",
  approveAll: "Approve all",
  rejectAll: "Reject all",
  choose: "Choose",
  back: "Back",
  run: "Run",
} as const;

export const ApprovalAnswerSchema = Schema.Literals(approvalAnswers);

export type ApprovalAnswer = typeof ApprovalAnswerSchema.Type;

export const PressIdSchema = ClientMessageIdSchema;

const IndexSchema = Schema.Int.pipe(
  Schema.check(Schema.isGreaterThanOrEqualTo(0))
);

export const PressApprovalFrameSchema = Schema.TaggedStruct("PressApproval", {
  pressId: PressIdSchema,
  itemId: Schema.String,
  pendingApprovalId: Schema.String,
  answer: ApprovalAnswerSchema,
  choice: Schema.optionalKey(IndexSchema),
  selection: Schema.optionalKey(Schema.Array(IndexSchema)),
});

export type PressApprovalFrame = typeof PressApprovalFrameSchema.Type;

export const ShowApprovalDetailsFrameSchema = Schema.TaggedStruct(
  "ShowApprovalDetails",
  {
    pressId: PressIdSchema,
    pendingApprovalId: Schema.String,
  }
);

export type ShowApprovalDetailsFrame =
  typeof ShowApprovalDetailsFrameSchema.Type;

export const PressUndoFrameSchema = Schema.TaggedStruct("PressUndo", {
  pressId: PressIdSchema,
  itemId: Schema.String,
  receiptItemId: Schema.String,
});

export type PressUndoFrame = typeof PressUndoFrameSchema.Type;

export const PressStoredFrameSchema = Schema.TaggedStruct("PressStored", {
  pressId: PressIdSchema,
});

export const PressAnsweredFrameSchema = Schema.TaggedStruct("PressAnswered", {
  pressId: Schema.String,
  notice: Schema.optionalKey(Schema.String),
});
