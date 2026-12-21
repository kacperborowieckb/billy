import { Clock, Effect, Option, Predicate } from "effect";

import { shortenedTo } from "../approval/approval-summary.ts";
import type { OwnerSummaryAccess } from "../approval/approval-summary.ts";
import type { CodeOffer, CodeOfferChoice } from "../approval/code-offer.ts";
import { mcpCatalogToolOf, mcpEntryOf } from "./mcp-catalog.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
import { noCard } from "./mcp-mail-arguments.ts";
import { mailOfferOf, needsRead } from "./mcp-mail-kinds.ts";
import type { ShownMail } from "./mcp-mail-kinds.ts";
import type { McpOwnerReading } from "./mcp-owner-read.ts";
import { callRefusalOf, pinnedMcpCopyOf } from "./mcp-tool-services.ts";
import type { McpCallInput, McpToolServices } from "./mcp-tool-services.ts";

export const mailChoiceNames = {
  send: "Send",
  save: "Save as draft",
  no: "No",
} as const;

export const sentMailReplies = {
  executed: "Sent.",
  failed: "The mail was not sent",
  unconfirmed:
    "I cannot confirm that the mail left. I do not try it again. Look in your sent mail first.",
};

export const savedDraftReplies = {
  executed: "Saved as a draft. Nothing was sent.",
  failed: "The draft was not saved, and nothing was sent",
  unconfirmed:
    "I cannot confirm that the draft was saved. Nothing was sent. Look in your drafts first.",
};

const addressLineOf = (label: string, addresses: readonly string[]) =>
  addresses.length === 0 ? [] : [`${label}: ${addresses.join(", ")}`];

const cardTextOf = (displayName: string, mail: ShownMail) =>
  [
    `${displayName}: ${mail.heading}`,
    ...mail.notes,
    "",
    ...addressLineOf("To", mail.to),
    ...addressLineOf("Cc", mail.cc),
    ...addressLineOf("Bcc", mail.bcc),
    mail.subject === "" ? "No subject" : `Subject: ${mail.subject}`,
    "",
    mail.text === "" ? "No text of your own" : mail.text,
  ].join("\n");

const maxSummaryCharacters = 300;

const summaryOf = (
  { displayName }: McpCatalogEntry,
  change: string,
  { to, cc, bcc, subject }: ShownMail
) =>
  shortenedTo(
    maxSummaryCharacters,
    `${displayName}: ${change} to ${[...to, ...cc, ...bcc].join(", ")}, subject ${JSON.stringify(subject)}`
  );

const reachesUnreadService = noCard(
  "This run read text from another place, and code must read the mail service to find the recipients. Read the mail in this run first, and then call this tool again."
);

const checkedCallsOf = Effect.fnUntraced(function* checkedCallsOf(
  services: McpToolServices,
  entry: McpCatalogEntry,
  calls: readonly McpCallInput[]
) {
  for (const call of calls) {
    if (pinnedMcpCopyOf(services, entry, call.tool) === undefined) {
      return yield* noCard(
        "The service changed this tool after its review. Tell the Owner that you cannot offer it now."
      );
    }
    const refusal = callRefusalOf(services, call);
    if (refusal !== undefined) {
      return yield* noCard(refusal);
    }
  }
});

export const mcpMailCardOf = (
  services: Pick<McpToolServices, "catalog">,
  { connection, tool }: Pick<McpCallInput, "connection" | "tool">
) => {
  const entry = mcpEntryOf(services.catalog, connection);
  return entry === undefined
    ? undefined
    : mcpCatalogToolOf(entry, tool)?.mailCard;
};

export const mcpMailOfferOf = Effect.fnUntraced(function* mcpMailOfferOf(
  { services, eventId }: Pick<McpOwnerReading, "services" | "eventId">,
  call: McpCallInput,
  { mayReachDestinations }: OwnerSummaryAccess
) {
  const entry = mcpEntryOf(services.catalog, call.connection);
  const card = mcpMailCardOf(services, call);
  if (entry === undefined || card === undefined) {
    return Option.none<CodeOffer>();
  }
  if (!mayReachDestinations && needsRead(card, call)) {
    return yield* reachesUnreadService;
  }
  const reading = {
    services,
    eventId,
    deadlineMillis:
      (yield* Clock.currentTimeMillis) +
      services.behavior.mcpApprovalReadTimeoutMillis,
  };
  const { shown, send, saved } = yield* mailOfferOf(
    { entry, reading, call },
    card
  );
  const { connection } = call;
  const sendInput = { connection, tool: send.tool, arguments: send.args };
  const saveInput =
    saved === undefined
      ? undefined
      : { connection, tool: saved.tool, arguments: saved.args };
  yield* checkedCallsOf(
    services,
    entry,
    [sendInput, saveInput].filter(Predicate.isNotUndefined)
  );
  const choices: CodeOfferChoice[] = [
    {
      name: mailChoiceNames.send,
      calls: [
        {
          input: sendInput,
          summary: summaryOf(entry, "send a mail", shown),
          ...(send.contentFingerprint === undefined
            ? {}
            : { contentFingerprint: send.contentFingerprint }),
        },
      ],
      replies: sentMailReplies,
    },
    ...(saveInput === undefined
      ? []
      : [
          {
            name: mailChoiceNames.save,
            calls: [
              {
                input: saveInput,
                summary: summaryOf(entry, "save a draft", shown),
              },
            ],
            replies: savedDraftReplies,
          },
        ]),
    { name: mailChoiceNames.no, calls: [] },
  ];
  return Option.some<CodeOffer>({
    cardText: cardTextOf(entry.displayName, shown),
    choices,
  });
});
