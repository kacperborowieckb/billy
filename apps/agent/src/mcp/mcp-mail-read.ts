import { Effect, Option, Schema } from "effect";

import { fingerprintOfTargetState } from "../approval/target-fingerprint.ts";
import type { McpMailCard } from "./mcp-mail-card.ts";
import { isHtmlOfPlainText, mailTextOf } from "./mcp-mail-text.ts";
import { readResultForOwner } from "./mcp-owner-read.ts";
import type { McpOwnerReading } from "./mcp-owner-read.ts";
import { mcpResultObjectOf } from "./mcp-result-path.ts";

const OptionalText = Schema.optionalKey(Schema.NullOr(Schema.String));

const OptionalTexts = Schema.optionalKey(
  Schema.NullOr(Schema.Array(Schema.String))
);

const recipientFields = {
  sender: OptionalText,
  toRecipients: OptionalTexts,
  ccRecipients: OptionalTexts,
  bccRecipients: OptionalTexts,
};

const MailSchema = Schema.Struct({
  id: Schema.String,
  ...recipientFields,
  date: OptionalText,
  subject: OptionalText,
  plaintextBody: OptionalText,
  labelIds: OptionalTexts,
  attachmentIds: OptionalTexts,
  attachments: Schema.optionalKey(
    Schema.NullOr(Schema.Array(Schema.Struct({ filename: OptionalText })))
  ),
});

type MailResult = typeof MailSchema.Type;

const DraftSchema = Schema.Struct({
  id: Schema.String,
  messageId: OptionalText,
  ...recipientFields,
  subject: OptionalText,
  plaintextBody: OptionalText,
  htmlBody: OptionalText,
});

const RawDraftSchema = Schema.Struct({
  id: Schema.String,
  raw: Schema.String.check(Schema.isMinLength(1)),
});

const SentMailSchema = Schema.Struct({
  threads: Schema.Array(
    Schema.Struct({
      messages: Schema.Array(
        Schema.Struct({ sender: OptionalText, labelIds: OptionalTexts })
      ),
    })
  ),
});

export interface MailToAnswer {
  readonly sender: string | undefined;
  readonly to: readonly string[];
  readonly cc: readonly string[];
  readonly date: string | undefined;
  readonly subject: string;
  readonly text: string | undefined;
  readonly sentByOwner: boolean;
  readonly attachmentNames: readonly string[];
  readonly attachmentCount: number;
}

export interface MailDraft {
  readonly to: readonly string[];
  readonly cc: readonly string[];
  readonly bcc: readonly string[];
  readonly subject: string;
  readonly text: string;
  readonly hasFormatting: boolean;
  readonly mayHoldUnseenPart: boolean;
  readonly fingerprint: string;
}

const sentLabel = "SENT";

const decodedRead = Effect.fnUntraced(function* decodedRead<Decoded>(
  reading: McpOwnerReading,
  call: Parameters<typeof readResultForOwner>[1],
  schema: Schema.Decoder<Decoded>
) {
  const result = yield* readResultForOwner(reading, call);
  return result.pipe(
    Option.flatMap(mcpResultObjectOf),
    Option.flatMap(Schema.decodeUnknownOption(schema))
  );
});

const mailToAnswerOf = (mail: MailResult): MailToAnswer => {
  const attachments = mail.attachments ?? [];
  return {
    sender: mail.sender ?? undefined,
    to: mail.toRecipients ?? [],
    cc: mail.ccRecipients ?? [],
    date: mail.date ?? undefined,
    subject: mail.subject ?? "",
    text: mail.plaintextBody ?? undefined,
    sentByOwner: (mail.labelIds ?? []).includes(sentLabel),
    attachmentNames: attachments.flatMap(({ filename }) =>
      filename === undefined || filename === null ? [] : [filename]
    ),
    attachmentCount: Math.max(
      attachments.length,
      (mail.attachmentIds ?? []).length
    ),
  };
};

export const readMail = (
  reading: McpOwnerReading,
  connection: string,
  { readTool, messageId }: { readTool: string; messageId: string }
) =>
  decodedRead(
    reading,
    { connection, tool: readTool, arguments: { messageId } },
    MailSchema
  ).pipe(
    Effect.map(Option.filter(({ id }) => id === messageId)),
    Effect.map(Option.map(mailToAnswerOf))
  );

export const readMailDraft = Effect.fnUntraced(function* readMailDraft(
  reading: McpOwnerReading,
  connection: string,
  { readTool, draftId }: { readTool: string; draftId: string }
) {
  const draftIn = <Decoded extends { readonly id: string }>(
    messageFormat: string,
    schema: Schema.Decoder<Decoded>
  ) =>
    decodedRead(
      reading,
      { connection, tool: readTool, arguments: { draftId, messageFormat } },
      schema
    ).pipe(Effect.map(Option.filter(({ id }) => id === draftId)));
  const raw = yield* draftIn("RAW", RawDraftSchema);
  const draft = yield* draftIn("FULL_CONTENT", DraftSchema);
  if (Option.isNone(draft)) {
    return Option.none<MailDraft>();
  }
  const {
    messageId = null,
    toRecipients,
    ccRecipients,
    bccRecipients,
    subject,
    plaintextBody,
    htmlBody,
  } = draft.value;
  const html = htmlBody ?? "";
  const shown = {
    to: toRecipients ?? [],
    cc: ccRecipients ?? [],
    bcc: bccRecipients ?? [],
    subject: subject ?? "",
    text: mailTextOf(plaintextBody ?? ""),
  };
  if (Option.isNone(raw) && (messageId === null || shown.text.trim() === "")) {
    return Option.none<MailDraft>();
  }
  return Option.some<MailDraft>({
    ...shown,
    hasFormatting: html !== "" && !isHtmlOfPlainText(html, shown.text),
    mayHoldUnseenPart: Option.isNone(raw),
    fingerprint: yield* fingerprintOfTargetState({
      ...shown,
      messageId,
      htmlBody: html,
      raw: Option.match(raw, {
        onNone: () => null,
        onSome: (found) => found.raw,
      }),
    }),
  });
});

export const ownAddressesOf = (
  reading: McpOwnerReading,
  connection: string,
  {
    readTool,
    arguments: args,
  }: Extract<McpMailCard, { readonly _tag: "Reply" }>["sentMail"]
) =>
  decodedRead(
    reading,
    { connection, tool: readTool, arguments: args },
    SentMailSchema
  ).pipe(
    Effect.map(
      Option.match({
        onNone: () => [],
        onSome: ({ threads }) =>
          threads
            .flatMap(({ messages }) => messages)
            .flatMap(({ sender, labelIds }) =>
              (labelIds ?? []).includes(sentLabel) &&
              sender !== undefined &&
              sender !== null
                ? [sender]
                : []
            ),
      })
    )
  );
