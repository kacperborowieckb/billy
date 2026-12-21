import { Schema } from "effect";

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
    : `Before you connect ${displayName}: when I read your ${dataNotice.text}, I send the text to the AI model that writes my answers. My debug records keep the text for ${traceRetentionDays} days. The person who runs this Billy has no view that shows it.`;
