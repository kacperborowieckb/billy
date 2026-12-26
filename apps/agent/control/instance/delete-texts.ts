import type { InstancePart } from "./instance-parts.ts";
import type { WebhookResult } from "./telegram-webhook-removal.ts";

const partLine = ({ label, details }: InstancePart) =>
  details === undefined ? `  ${label}` : `  ${label} (${details})`;

export const confirmationText = ({
  accountName,
  instance,
  parts,
  hasWorker,
}: {
  readonly accountName: string;
  readonly instance: string;
  readonly parts: readonly InstancePart[];
  readonly hasWorker: boolean;
}) =>
  [
    `Cloudflare account: ${accountName}`,
    `Instance: ${instance}`,
    "",
    hasWorker
      ? "This will be deleted:"
      : "The Worker of this Instance does not exist. These parts have the names of the Instance and will be deleted:",
    ...parts.map(partLine),
    "",
    ...(hasWorker
      ? [
          "The webhook of the Telegram bot will be removed too, when this version of Billy can do it.",
        ]
      : []),
    "Everything that Billy knows about each person goes with it. There is no undo and no export.",
    "",
  ].join("\n");

export const nameQuestion = (instance: string) =>
  `Type ${instance} to delete it:`;

export const wrongNameText =
  "This is not the name of the Instance. Nothing was deleted.";

export const nothingFoundText = (accountName: string, instance: string) =>
  `The Cloudflare account ${accountName} has nothing of an Instance with the name ${instance}. Nothing was deleted.`;

export const webhookStartText =
  "Removing the webhook of the Telegram bot. This can need a minute...";

export const checkText = "Reading the account again. This can need a minute...";

const botAdvice =
  "To use the same bot for a new Billy, paste its token in ./billy setup and answer yes when it asks to move the bot. Without a new Billy, delete the bot in BotFather.";

const webhookTexts = {
  removed: "Removed the webhook of the Telegram bot.",
  "not-set": "The Telegram bot had no webhook.",
  "other-address":
    "The Telegram bot works for a different address now, so its webhook stays.",
  "not-removed": `Could not remove the webhook of the Telegram bot. ${botAdvice}`,
} as const satisfies Record<WebhookResult, string>;

export const webhookText = (result: WebhookResult) => webhookTexts[result];

export const webhookWithoutWorkerText = `Only the Worker can remove the webhook of the Telegram bot, and it does not exist now. If an earlier run did not remove the webhook: ${botAdvice}`;

export const workerStaysText =
  "The Worker stays, and so does each part that comes after it. Billy does not work correctly now, because its Operator token is new and its webhook can be gone.";

export const deletedText = ({ label }: InstancePart) => `Deleted: ${label}`;

export const notDeletedText = ({ label }: InstancePart, reason: string) =>
  `Not deleted: ${label}. ${reason}`;

const runAgainText =
  "Run the same command again. It goes on with what is left.";

export const leftText = (parts: readonly InstancePart[]) =>
  [
    "",
    "The Instance is not fully deleted. This is left and can cost money:",
    ...parts.map(partLine),
    runAgainText,
  ].join("\n");

export const notCheckedText = (
  parts: readonly InstancePart[],
  reason: string
) =>
  [
    "",
    `Could not read the account again. ${reason}`,
    ...(parts.length === 0
      ? ["Each delete worked, but the check at the end did not run."]
      : ["This is probably left and can cost money:", ...parts.map(partLine)]),
    runAgainText,
  ].join("\n");

export const allDeletedText = (instance: string) =>
  [
    "",
    `The Instance ${instance} is deleted. The account was read again, and nothing of it is left.`,
  ].join("\n");

export const onlyYouText = [
  "",
  "Only you can remove these, if you do not need them:",
  "  The Telegram bot: send /deletebot to https://t.me/BotFather",
  "  The Anthropic key: https://platform.claude.com/settings/keys",
  "  The Cloudflare token for models: https://dash.cloudflare.com/profile/api-tokens",
  "  An AI Gateway, a provider key in it, and credits: https://dash.cloudflare.com/?to=/:account/ai/ai-gateway",
  "  The Workers Paid plan, which costs money each month: https://dash.cloudflare.com/?to=/:account/workers/plans",
  "  Sign-ins that Billy got at Google: https://myaccount.google.com/connections",
  "  Sign-ins that Billy got at Notion: https://www.notion.com/help/add-and-manage-connections-with-the-api",
  "",
  "The Telegram chat stays until you delete it in Telegram. The metrics of the Instance expire by themselves.",
  "Unused layers of the deleted images can stay in the image registry of the account. This command does not remove them, because Cloudflare can only clean the whole account.",
].join("\n");
