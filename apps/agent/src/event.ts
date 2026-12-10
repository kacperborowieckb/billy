import { Schema } from "effect";

import { ChannelNameSchema } from "./channels/channel-name.ts";
import { fileRefusals } from "./file/message-file.ts";
import { approvalAnswers } from "./personal-agent/storage-values.ts";

export const ownerMessageFields = {
  channel: ChannelNameSchema,
  channelUpdateId: Schema.String,
  conversationId: Schema.String,
  channelMessageId: Schema.String,
  repliedToChannelMessageId: Schema.optionalKey(Schema.String),
  text: Schema.String,
  forwardOrigin: Schema.optionalKey(Schema.String),
  fileRefusal: Schema.optionalKey(Schema.Literals(fileRefusals)),
  sentAt: Schema.String,
};

export const scheduleFiredFields = {
  scheduleId: Schema.String,
  dueAt: Schema.String,
};

export const triggerFiredFields = {
  fireId: Schema.String,
};

export const approvalAnsweredFields = {
  channel: ChannelNameSchema,
  pressId: Schema.String,
  conversationId: Schema.String,
  channelMessageId: Schema.String,
  pendingApprovalId: Schema.String,
  answer: Schema.Literals(approvalAnswers),
  choice: Schema.optionalKey(Schema.Int),
  lineSelection: Schema.optionalKey(Schema.Int),
};

export const undoPressedFields = {
  channel: ChannelNameSchema,
  pressId: Schema.String,
  conversationId: Schema.String,
  channelMessageId: Schema.String,
  receiptItemId: Schema.String,
};

export const EventSchema = Schema.TaggedUnion({
  OwnerMessage: ownerMessageFields,
  ScheduleFired: scheduleFiredFields,
  ApprovalAnswered: approvalAnsweredFields,
  UndoPressed: undoPressedFields,
  TriggerFired: triggerFiredFields,
});

export const OwnerMessageSchema = EventSchema.cases.OwnerMessage;

export const ScheduleFiredSchema = EventSchema.cases.ScheduleFired;

export const ApprovalAnsweredSchema = EventSchema.cases.ApprovalAnswered;

export const UndoPressedSchema = EventSchema.cases.UndoPressed;

export const TriggerFiredSchema = EventSchema.cases.TriggerFired;

export type Event = typeof EventSchema.Type;

export type OwnerMessage = typeof OwnerMessageSchema.Type;

export type ScheduleFired = typeof ScheduleFiredSchema.Type;

export type TriggerFired = typeof TriggerFiredSchema.Type;

export type ApprovalAnswered = typeof ApprovalAnsweredSchema.Type;

export type UndoPressed = typeof UndoPressedSchema.Type;

export type ApprovalAnswer = ApprovalAnswered["answer"];
