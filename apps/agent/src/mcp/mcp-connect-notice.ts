import { Schema } from "effect";

import { feedbackCommand } from "../feedback/feedback-text.ts";

export const McpDataNoticeSchema = Schema.Struct({
  text: Schema.String.pipe(
    Schema.check(Schema.isPattern(/^[a-z][a-z ]{0,31}$/u))
  ),
});

interface NotifiedEntry {
  readonly displayName: string;
  readonly dataNotice?: typeof McpDataNoticeSchema.Type;
}

export const connectDataNoticeOf = (
  { displayName, dataNotice }: NotifiedEntry,
  traceRetentionDays: number
) =>
  dataNotice === undefined
    ? undefined
    : `Before you connect ${displayName}: when I read your ${dataNotice.text}, I send the text to the AI model that writes my answers. My debug records keep the text for ${traceRetentionDays} days. If you joined with an invite, the person who runs this Billy can see it only in the runs that you share with ${feedbackCommand}, and those stay until they close your feedback.`;
