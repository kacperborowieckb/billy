import type { ModelPath } from "../../src/model-gateway/model-access.ts";
import { defaultInstanceName } from "../instance/instance-names.ts";
import type { Requirement } from "./account-readiness.ts";

export const commandsOf = (instance: string) => {
  const suffix = instance === defaultInstanceName ? "" : ` --name ${instance}`;
  return {
    setup: `./billy setup${suffix}`,
    delete: `./billy delete${suffix}`,
  };
};

export const missingTexts: Readonly<Record<Requirement, string>> = {
  "workers-paid":
    "Billy needs the Workers Paid plan (5 USD per month), and this account does not seem to have it. Turn it on here:\n  https://dash.cloudflare.com/?to=/:account/workers/plans",
  r2: "Billy keeps files in R2, and R2 is off in this account. Turn it on here (Billy normally stays in its free amount):\n  https://dash.cloudflare.com/?to=/:account/r2",
  subdomain:
    "Billy needs a workers.dev address, and this account has none. Open this page one time and choose a name:\n  https://dash.cloudflare.com/?to=/:account/workers/onboarding",
};

export const botGuide = [
  "",
  "Billy needs a Telegram bot of his own.",
  "  1. Open https://t.me/BotFather and send /newbot.",
  "  2. Give it a name and a username.",
  "  3. Copy the token from the answer and paste it here. It is not shown.",
].join("\n");

export const modelGuides: Readonly<Record<ModelPath, string>> = {
  anthropic: [
    "",
    "Web Search needs Cloudflare credits, so Billy cannot search the web with an Anthropic key. All else works.",
    "Make a key here and paste it. It is not shown.",
    "  https://platform.claude.com/settings/keys",
  ].join("\n"),
  "ai-gateway": [
    "",
    "  1. Buy credits: https://dash.cloudflare.com/?to=/:account/ai/ai-gateway > Credits Available > Manage > Top-up credits.",
    "     Without credits Billy cannot answer.",
    '  2. Make a token: https://dash.cloudflare.com/?to=/:account/ai/workers-ai > Use REST API > "Create a Workers AI API Token".',
    "  3. Paste the token here. It is not shown.",
  ].join("\n"),
};

export const existingInstanceText = (instance: string) =>
  `The Instance ${instance} is deployed already. Setup goes on with it and does not yet update its version, its bot, or its model.`;

export const halfDeletedText = (instance: string) =>
  `The Directory of ${instance} has an Owner, but its Worker is gone, so its keys are lost. Run ${commandsOf(instance).delete} first, and then ${commandsOf(instance).setup}.`;

const minutesAndSeconds = (milliseconds: number) => {
  const seconds = Math.round(milliseconds / 1000);
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
};

export interface FinishedSetup {
  readonly instance: string;
  readonly isAlive: boolean;
  readonly botUsername: string;
  readonly workerUrl: string;
  readonly tokenFile: string;
  readonly tookMilliseconds: number;
}

export const finishedText = ({
  instance,
  isAlive,
  botUsername,
  workerUrl,
  tokenFile,
  tookMilliseconds,
}: FinishedSetup) => {
  const commands = commandsOf(instance);
  return [
    "",
    `${isAlive ? "Billy is alive." : "Billy is deployed and has an Owner. Setup did not wait for a message from him."} Setup took ${minutesAndSeconds(tookMilliseconds)}.`,
    "",
    `  Chat:    https://t.me/${botUsername}`,
    "  Cost:    5 USD per month for the Workers Paid plan, plus the use of the model.",
    `  Update:  git pull, and then ${commands.setup}. This does not update yet: https://github.com/kacperborowieckb/billy/issues/1240`,
    `  Delete:  ${commands.delete}`,
    `  Token:   ${tokenFile} is the Operator token of this Instance. Keep it private.`,
    "",
    "Optional, for the Connect buttons of services: open https://t.me/BotFather, send /setdomain, choose your bot, and send this address:",
    `  ${new URL(workerUrl).host}`,
  ].join("\n");
};
