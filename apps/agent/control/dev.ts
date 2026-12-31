import nodePath from "node:path";

import { Console, Effect } from "effect";

import { fakeDevModel, realDevModel } from "./dev-model.ts";
import { throwawaySecretsForDev, throwawaySecretsPath } from "./dev-secrets.ts";
import { startLocalBrowser } from "./local-browser-server.ts";
import { startLocalFakes } from "./local-fakes.ts";
import type { FakeTelegramMessage } from "./local-fakes.ts";
import { agentRoot, wranglerConfigPath } from "./workspace.ts";
import { runWranglerAttached, runWranglerQuietly } from "./wrangler.ts";

const devWorkerMain = "control/dev-worker.ts";

const localState = [".wrangler/state"];

const renderSent = (message: FakeTelegramMessage) =>
  `Fake Telegram: sendMessage to chat ${message.chatId}, reply to message ${message.replyToMessageId ?? "none"}: "${message.text}"`;

const renderThrowawaySecrets = (names: readonly string[]) =>
  `No .dev.vars: this run uses throwaway values for ${names.join(", ")}. They are in ${nodePath.relative(agentRoot, throwawaySecretsPath(wranglerConfigPath))}, and the control commands read OPERATOR_TOKEN from there for a Worker on this machine.`;

const allInterfaces = "0.0.0.0";

export const runLocalWorker = Effect.fnUntraced(function* runLocalWorker({
  lan,
  realModel,
}: {
  readonly lan: boolean;
  readonly realModel: boolean;
}) {
  const chosenModel = realModel ? yield* realDevModel : undefined;
  const fakes = yield* startLocalFakes();
  const model = chosenModel ?? fakeDevModel(fakes.aiGatewayUrl);
  const localBrowserUrl = yield* startLocalBrowser();
  yield* runWranglerQuietly([
    "d1",
    "migrations",
    "apply",
    "DIRECTORY",
    "--local",
    "--persist-to",
    ...localState,
  ]);
  yield* Console.log(
    `Fake Telegram API: ${fakes.telegramApiUrl}\n${model.notice}`
  );
  const secrets = yield* Effect.sync(() =>
    throwawaySecretsForDev(wranglerConfigPath)
  );
  const secretNames = Object.keys(secrets);
  if (secretNames.length > 0) {
    yield* Console.log(renderThrowawaySecrets(secretNames));
  }
  yield* fakes.nextTelegramMessage.pipe(
    Effect.flatMap((message) => Console.log(renderSent(message))),
    Effect.forever,
    Effect.forkScoped
  );
  yield* runWranglerAttached(
    [
      "dev",
      devWorkerMain,
      "--local",
      "--persist-to",
      ...localState,
      "--var",
      `TELEGRAM_API_URL:${fakes.telegramApiUrl}`,
      "--var",
      `ANTHROPIC_API_URL:${fakes.anthropicApiUrl}`,
      "--var",
      `LOCAL_BROWSER_URL:${localBrowserUrl}`,
      ...model.args,
      ...(lan ? ["--ip", allInterfaces] : []),
    ],
    { ...secrets, ...model.env }
  );
}, Effect.scoped);
