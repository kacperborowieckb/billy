import type { JSONValue } from "ai";
import { Effect, Option } from "effect";

import type { OfferedCall } from "../approval/code-offer.ts";
import { ToolFailed } from "../model-gateway/tool-failed.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
import { quotedServiceText } from "./mcp-line-text.ts";
import {
  checkedMail,
  ComposeArguments,
  decodedArguments,
  DraftToSendArguments,
  ForwardArguments,
  isUnset,
  noCard,
  recipientArgumentsOf,
  ReplyArguments,
} from "./mcp-mail-arguments.ts";
import type { Recipients } from "./mcp-mail-arguments.ts";
import type { McpMailCard } from "./mcp-mail-card.ts";
import { ownAddressesOf, readMail, readMailDraft } from "./mcp-mail-read.ts";
import type { MailToAnswer } from "./mcp-mail-read.ts";
import { mailTextOf, withoutAddresses } from "./mcp-mail-text.ts";
import type { McpOwnerReading } from "./mcp-owner-read.ts";
import type { McpCallInput } from "./mcp-tool-services.ts";

export const savedOnlyFromCardReason = noCard(
  "Code saves a draft only when the Owner taps Save as draft on the card of a mail. To make that card, call the tool that sends the mail. Nothing is sent before the tap."
).message;

export interface ShownMail extends Recipients {
  readonly heading: string;
  readonly subject: string;
  readonly text: string;
  readonly notes: readonly string[];
}

export interface MailOffer {
  readonly shown: ShownMail;
  readonly send: Pick<OfferedCall, "contentFingerprint"> & {
    readonly tool: string;
    readonly args: Readonly<Record<string, JSONValue>>;
  };
  readonly saved:
    | {
        readonly tool: string;
        readonly args: Readonly<Record<string, JSONValue>>;
      }
    | undefined;
}

interface OfferSource {
  readonly entry: McpCatalogEntry;
  readonly reading: McpOwnerReading;
  readonly call: McpCallInput;
}

const composedOffer = Effect.fnUntraced(function* composedOffer(
  { call }: OfferSource,
  { saveTool }: Extract<McpMailCard, { readonly _tag: "Compose" }>
) {
  const args = yield* decodedArguments(ComposeArguments, call.arguments);
  const mail = yield* checkedMail({
    to: args.to ?? [],
    cc: args.cc ?? [],
    bcc: args.bcc ?? [],
    subject: args.subject ?? "",
    text: mailTextOf(args.body),
  });
  const mailArguments = {
    ...recipientArgumentsOf(mail),
    subject: mail.subject,
    body: mail.text,
  };
  return {
    shown: { ...mail, heading: "Send this mail?", notes: [] },
    send: { tool: call.tool, args: mailArguments },
    saved: { tool: saveTool, args: mailArguments },
  } satisfies MailOffer;
});

const draftOffer = Effect.fnUntraced(function* draftOffer(
  { reading, call }: OfferSource,
  { readDraftTool }: Extract<McpMailCard, { readonly _tag: "Compose" }>
) {
  const { draftId } = yield* decodedArguments(
    DraftToSendArguments,
    call.arguments
  );
  const found = yield* readMailDraft(reading, call.connection, {
    readTool: readDraftTool,
    draftId,
  });
  if (Option.isNone(found)) {
    return yield* noCard(
      "Code could not read this draft in full. It is gone, or it has an attachment that the card cannot show. Tell the Owner to send it in the mail service."
    );
  }
  const { hasFormatting, fingerprint, ...content } = found.value;
  if (hasFormatting) {
    return yield* noCard(
      "This draft has formatting, so the card cannot show all of it, such as the target of a link. Tell the Owner to send it in the mail service, or offer a new mail with its plain text."
    );
  }
  if (content.text.length > reading.services.behavior.mcpResultMaxCharacters) {
    return yield* noCard(
      "This draft is too long for a card. Tell the Owner to send it in the mail service."
    );
  }
  const mail = yield* checkedMail(content);
  return {
    shown: {
      ...mail,
      heading: "Send this draft?",
      notes: ["If you do not send it, the draft stays as it is."],
    },
    send: {
      tool: call.tool,
      args: { draftId },
      contentFingerprint: fingerprint,
    },
    saved: undefined,
  } satisfies MailOffer;
});

const readMailOrFail = Effect.fnUntraced(function* readMailOrFail(
  { reading, call }: OfferSource,
  readTool: string,
  messageId: string
) {
  const mail = yield* readMail(reading, call.connection, {
    readTool,
    messageId,
  });
  return yield* Effect.fromOption(mail).pipe(
    Effect.mapError(() =>
      noCard(
        "Code could not read the original mail. Read its thread, and use the id of one of its messages as messageId."
      )
    )
  );
});

const repliedRecipientsOf = Effect.fnUntraced(function* repliedRecipientsOf(
  { reading, call }: OfferSource,
  { sentMail }: Extract<McpMailCard, { readonly _tag: "Reply" }>,
  { original, replyAll }: { original: MailToAnswer; replyAll: boolean }
) {
  const { sender, sentByOwner, to, cc } = original;
  const first = sender === undefined ? [] : [sender];
  if (sentByOwner) {
    return {
      to: withoutAddresses(to, first),
      cc: replyAll ? withoutAddresses(cc, [...first, ...to]) : [],
    };
  }
  if (!replyAll) {
    return { to: first, cc: [] };
  }
  const own = withoutAddresses(
    yield* ownAddressesOf(reading, call.connection, sentMail),
    first
  );
  const all = withoutAddresses([...first, ...to], own);
  return { to: all, cc: withoutAddresses(cc, [...own, ...all]) };
});

const withPrefix = (prefix: string, known: RegExp, subject: string) =>
  known.test(subject) ? subject : `${prefix} ${subject}`.trimEnd();

const replySubjectOf = (subject: string) =>
  withPrefix("Re:", /^re:/iu, subject.trim());

const forwardSubjectOf = (subject: string) =>
  withPrefix("Fwd:", /^(?:fwd|fw):/iu, subject.trim());

const replyOffer = Effect.fnUntraced(function* replyOffer(
  source: OfferSource,
  card: Extract<McpMailCard, { readonly _tag: "Reply" }>
) {
  const {
    messageId,
    body,
    replyAll = false,
    ...given
  } = yield* decodedArguments(ReplyArguments, source.call.arguments);
  const original = yield* readMailOrFail(source, card.readMailTool, messageId);
  const found = yield* repliedRecipientsOf(source, card, {
    original,
    replyAll,
  });
  const mail = yield* checkedMail({
    to: given.to ?? found.to,
    cc: given.cc ?? found.cc,
    bcc: given.bcc ?? [],
    subject: replySubjectOf(original.subject),
    text: mailTextOf(body),
  });
  const mailArguments = {
    ...recipientArgumentsOf(mail),
    subject: mail.subject,
    body: mail.text,
    replyToMessageId: messageId,
  };
  return {
    shown: { ...mail, heading: "Send this reply?", notes: [] },
    send: { tool: card.sendTool, args: mailArguments },
    saved: { tool: card.saveTool, args: mailArguments },
  } satisfies MailOffer;
});

const maxOriginalNameCharacters = 200;

const shownNameOf = (text: string) =>
  quotedServiceText(text, maxOriginalNameCharacters);

const attachmentsNoteOf = ({
  attachmentCount,
  attachmentNames,
}: MailToAnswer) => {
  const names = attachmentNames.flatMap((name) => shownNameOf(name) ?? []);
  const listed =
    names.length === attachmentCount ? `: ${names.join(", ")}` : "";
  return `The attachments of the original mail go with it (${attachmentCount})${listed}. A saved draft does not have them.`;
};

const forwardNotesOf = (
  { displayName }: McpCatalogEntry,
  original: MailToAnswer,
  canSave: boolean
) => {
  const from = shownNameOf(original.sender ?? "") ?? "an unknown sender";
  const subject = shownNameOf(original.subject) ?? "with no subject";
  return [
    `The original mail goes with it: from ${from}, ${subject}.`,
    ...(original.attachmentCount === 0 ? [] : [attachmentsNoteOf(original)]),
    `${displayName} writes the subject of the sent mail, so it can differ from the subject below.`,
    ...(canSave ? ["A saved draft holds the text of the original mail."] : []),
  ];
};

const forwardedTextOf = (text: string, original: MailToAnswer) =>
  [
    ...(text === "" ? [] : [text, ""]),
    "---------- Forwarded message ---------",
    `From: ${original.sender ?? ""}`,
    `Date: ${original.date ?? ""}`,
    `Subject: ${original.subject}`,
    `To: ${original.to.join(", ")}`,
    ...(original.cc.length === 0 ? [] : [`Cc: ${original.cc.join(", ")}`]),
    "",
    original.text ?? "",
  ].join("\n");

const forwardOffer = Effect.fnUntraced(function* forwardOffer(
  source: OfferSource,
  card: Extract<McpMailCard, { readonly _tag: "Forward" }>
) {
  const {
    messageId,
    forwardText = "",
    ...given
  } = yield* decodedArguments(ForwardArguments, source.call.arguments);
  const original = yield* readMailOrFail(source, card.readMailTool, messageId);
  const mail = yield* checkedMail({
    to: given.to ?? [],
    cc: given.cc ?? [],
    bcc: given.bcc ?? [],
    subject: forwardSubjectOf(original.subject),
    text: mailTextOf(forwardText),
  });
  const recipients = recipientArgumentsOf(mail);
  const canSave =
    original.text !== undefined &&
    original.text.length <=
      source.reading.services.behavior.mcpResultMaxCharacters;
  return {
    shown: {
      ...mail,
      heading: "Forward this mail?",
      notes: forwardNotesOf(source.entry, original, canSave),
    },
    send: {
      tool: source.call.tool,
      args: {
        messageId,
        ...recipients,
        ...(mail.text === "" ? {} : { forwardText: mail.text }),
      },
    },
    saved: canSave
      ? {
          tool: card.saveTool,
          args: {
            ...recipients,
            subject: mail.subject,
            body: forwardedTextOf(mail.text, original),
          },
        }
      : undefined,
  } satisfies MailOffer;
});

const offerSourceTag = (card: McpMailCard, call: McpCallInput) =>
  card._tag === "Compose" && !isUnset(call.arguments?.["draftId"])
    ? "Draft"
    : card._tag;

export const mailOfferOf = (
  source: OfferSource,
  card: McpMailCard
): Effect.Effect<MailOffer, ToolFailed> => {
  if (card._tag === "OnlyFromCard") {
    return Effect.fail(new ToolFailed({ message: savedOnlyFromCardReason }));
  }
  if (card._tag === "Reply") {
    return replyOffer(source, card);
  }
  if (card._tag === "Forward") {
    return forwardOffer(source, card);
  }
  return offerSourceTag(card, source.call) === "Draft"
    ? draftOffer(source, card)
    : composedOffer(source, card);
};

export const needsRead = (card: McpMailCard, call: McpCallInput) =>
  card._tag !== "OnlyFromCard" && offerSourceTag(card, call) !== "Compose";
