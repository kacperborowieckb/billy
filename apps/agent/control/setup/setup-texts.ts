import type { ModelPath } from "../../src/model-gateway/model-access.ts";
import { defaultInstanceName } from "../instance/instance-names.ts";
import type { Requirement } from "./account-readiness.ts";
import type { KeptSetting } from "./instance-settings.ts";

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

export const shortCommit = (commit: string) => commit.slice(0, 9);

export const existingInstanceText = (instance: string) =>
  `The Instance ${instance} is deployed already. Checking its version...`;

export const nameFromBeforeSetupText = (instance: string) =>
  `The name ${instance} belongs to an Instance from before ./billy setup. Setup does not change it. Only ${commandsOf(instance).delete} works with this name. Give your Instance a different name with --name.`;

export const olderCloneText = (instance: string, runningCommit: string) =>
  `Billy runs the version ${shortCommit(runningCommit)}, which is newer than this clone. An older version can damage his data, so setup changed nothing. Run git pull, and then ${commandsOf(instance).setup} again.`;

export const unknownVersionText = (instance: string) =>
  `Setup changed nothing. Run git pull in the clone that you want, and then ${commandsOf(instance).setup} again.`;

const dashboardSettings =
  "https://dash.cloudflare.com/?to=/:account/workers-and-pages > the Worker > Settings > Variables and Secrets";

export const unusableSettingText = (name: string) =>
  `This version of Billy cannot use the value of ${name} that the Instance has, so setup changed nothing. Correct the variable here, or delete it to get the value of the version, and then run the command again:\n  ${dashboardSettings}`;

const namesOf = (settings: readonly KeptSetting[]) =>
  settings.map(({ name }) => name).join(", ");

export const keptSettingsText = (kept: readonly KeptSetting[]) => {
  const changedByBoth = kept.filter(
    ({ isChangedByVersion }) => isChangedByVersion
  );
  return [
    `Your own settings stay: ${namesOf(kept)}.`,
    ...(changedByBoth.length === 0
      ? []
      : [
          `The new version also changed ${namesOf(changedByBoth)}, and your value stays. To get the value of the version, delete the variable here and run the command again. A name with a dot is a part of the variable before the dot.`,
          `  ${dashboardSettings}`,
        ]),
  ].join("\n");
};

export const replacedByEditText = (names: readonly string[]) =>
  `Your edit of wrangler.jsonc in this clone replaces the value of the Instance: ${names.join(", ")}.`;

export const earlierVersionRunsText = (instance: string) =>
  `The new version did not start. The earlier version of Billy still runs with all its data and settings. Run ${commandsOf(instance).setup} again.`;

export const unfinishedUpdateText = (instance: string) =>
  `The new version of Billy runs, but the deploy did not finish. Run ${commandsOf(instance).setup} again. It finishes the rest.`;

export const unknownStateText = (instance: string) =>
  `Cloudflare did not say which version runs now. Run ${commandsOf(instance).setup} again. It goes on from what it finds.`;

interface DeployedNames {
  readonly instance: string;
  readonly worker: string;
}

const lateRollbackWarning =
  "Do not do this later: after Billy worked with the new version, the earlier one cannot always read his data.";

export const silentVersionText = ({ instance, worker }: DeployedNames) =>
  [
    `Wait a minute, and then run ${commandsOf(instance).setup} again.`,
    `If it fails again right after an update, find the id of the earlier version and go back to it. ${lateRollbackWarning}`,
    `  cd apps/agent && pnpm exec wrangler deployments list --name ${worker}`,
    `  cd apps/agent && pnpm exec wrangler rollback <version id> --name ${worker}`,
  ].join("\n");

export const newVersionSilentText = (
  { instance, worker }: DeployedNames,
  earlierVersionId: string
) =>
  [
    `The new version is deployed, but Billy does not answer with it. Wait a minute, and then run ${commandsOf(instance).setup} again.`,
    `If it fails again, go back to the earlier version at once. ${lateRollbackWarning}`,
    `  cd apps/agent && pnpm exec wrangler rollback ${earlierVersionId} --name ${worker}`,
  ].join("\n");

export const oldContainerText = (instance: string) =>
  `The Worker of ${instance} is gone, but its container application is still there, and a new deploy would fail. Run ${commandsOf(instance).delete} first, and then ${commandsOf(instance).setup}.`;

export const halfDeletedText = (instance: string) =>
  `The Directory of ${instance} has an Owner, but its Worker is gone, so its keys are lost. Run ${commandsOf(instance).delete} first, and then ${commandsOf(instance).setup}.`;

export const minutesAndSeconds = (milliseconds: number) => {
  const seconds = Math.round(milliseconds / 1000);
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
};

export type SetupResult = "alive" | "owned" | "up-to-date" | "updated";

const headlines: Readonly<Record<SetupResult, string>> = {
  alive: "Billy is alive.",
  owned:
    "Billy is deployed and has an Owner. Setup did not wait for a message from him.",
  updated: "Billy is updated.",
  "up-to-date": "Billy is up to date.",
};

export interface FinishedSetup {
  readonly instance: string;
  readonly result: SetupResult;
  readonly botUsername: string;
  readonly workerUrl: string;
  readonly tokenFile: string;
  readonly tookMilliseconds: number;
}

export const finishedText = ({
  instance,
  result,
  botUsername,
  workerUrl,
  tokenFile,
  tookMilliseconds,
}: FinishedSetup) => {
  const commands = commandsOf(instance);
  return [
    "",
    `${headlines[result]} It took ${minutesAndSeconds(tookMilliseconds)}.`,
    "",
    `  Chat:    https://t.me/${botUsername}`,
    "  Cost:    5 USD per month for the Workers Paid plan, plus the use of the model.",
    `  Update:  git pull, and then ${commands.setup}`,
    `  Model:   ${commands.setup} --change-model changes the model choice or its key.`,
    `  Delete:  ${commands.delete}`,
    `  Token:   ${tokenFile} is the Operator token of this Instance. Keep it private.`,
    "",
    "Optional, for the Connect buttons of services: open https://t.me/BotFather, send /setdomain, choose your bot, and send this address:",
    `  ${new URL(workerUrl).host}`,
  ].join("\n");
};

export const dockerMissingText = (instance: string, hasChrome: boolean) =>
  [
    "",
    hasChrome
      ? "This version has a new image for the Chrome of Billy, and he keeps the earlier one now."
      : "Billy is ready. He looks at websites with a shared browser of Cloudflare now. More sites work with a Chrome of his own.",
    `Setup builds it with Docker, and Docker does not run on this computer. Install or start it, and then run ${commandsOf(instance).setup} again:`,
    "  https://docs.docker.com/get-started/get-docker/",
  ].join("\n");

export const chromeStartsText =
  "\nNow Billy gets his own Chrome. You can chat with him in this time.";

export const chromeReadyText = (tookMilliseconds: number) =>
  `Billy has his own Chrome. It took ${minutesAndSeconds(tookMilliseconds)}. His first look at a website can take 2 minutes.`;

export const chromeFailedText = (instance: string) =>
  `Billy himself works. Only the step for his Chrome did not finish. Run ${commandsOf(instance).setup} again. It goes on from there.`;
