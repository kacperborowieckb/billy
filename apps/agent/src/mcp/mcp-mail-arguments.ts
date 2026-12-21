import { Effect, Schema } from "effect";

import { ToolFailed } from "../model-gateway/tool-failed.ts";
import {
  isPlainAddress,
  isShownInFull,
  isShownInOneLine,
} from "./mcp-mail-text.ts";
import type { McpCallInput } from "./mcp-tool-services.ts";

export const noCard = (reason: string) =>
  new ToolFailed({
    message: `Nothing was sent, and there is no card for the Owner. ${reason}`,
  });

const Addresses = Schema.optionalKey(Schema.Array(Schema.String));

const recipientArguments = { to: Addresses, cc: Addresses, bcc: Addresses };

export const DraftToSendArguments = Schema.Struct({ draftId: Schema.String });

export const ComposeArguments = Schema.Struct({
  ...recipientArguments,
  subject: Schema.optionalKey(Schema.String),
  body: Schema.String,
});

export const ReplyArguments = Schema.Struct({
  messageId: Schema.String,
  ...recipientArguments,
  body: Schema.String,
  replyAll: Schema.optionalKey(Schema.Boolean),
});

export const ForwardArguments = Schema.Struct({
  messageId: Schema.String,
  ...recipientArguments,
  forwardText: Schema.optionalKey(Schema.String),
});

export const isUnset = (value: unknown) =>
  value === undefined ||
  value === null ||
  value === false ||
  value === "" ||
  (Array.isArray(value) && value.length === 0);

export const decodedArguments = Effect.fnUntraced(function* decodedArguments<
  Decoded,
>(schema: Schema.Decoder<Decoded>, args: McpCallInput["arguments"]) {
  const set = Object.fromEntries(
    Object.entries(args ?? {}).filter(([, value]) => !isUnset(value))
  );
  return yield* Schema.decodeUnknownEffect(schema)(set, {
    onExcessProperty: "error",
  }).pipe(
    Effect.mapError(({ message }) =>
      noCard(
        `The card can show only plain text to exact addresses, so the call can have no attachment, HTML, signature, or thread argument, and it must have a text. ${message}`
      )
    )
  );
});

export interface Recipients {
  readonly to: readonly string[];
  readonly cc: readonly string[];
  readonly bcc: readonly string[];
}

export const recipientArgumentsOf = ({ to, cc, bcc }: Recipients) => ({
  ...(to.length === 0 ? {} : { to: [...to] }),
  ...(cc.length === 0 ? {} : { cc: [...cc] }),
  ...(bcc.length === 0 ? {} : { bcc: [...bcc] }),
});

export const checkedMail = Effect.fnUntraced(function* checkedMail<
  Mail extends Recipients & { readonly subject: string; readonly text: string },
>(mail: Mail) {
  const recipients = [...mail.to, ...mail.cc, ...mail.bcc];
  if (recipients.length === 0) {
    return yield* noCard(
      "The mail has no recipient. Give the exact address of each recipient."
    );
  }
  if (!recipients.every(isPlainAddress)) {
    return yield* noCard(
      "A recipient is not a plain mail address, such as ana@example.com. Give only the address, with no name."
    );
  }
  if (!isShownInOneLine(mail.subject) || !isShownInFull(mail.text)) {
    return yield* noCard(
      "The subject or the text holds a character that the Owner cannot see. Write them again with visible characters only, and the subject in one line."
    );
  }
  return mail;
});
