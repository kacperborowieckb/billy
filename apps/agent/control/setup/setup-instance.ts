import { Clock, Console, Effect, Option, Redacted } from "effect";

import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import { instanceNamesOf } from "../instance/instance-names.ts";
import { readInstanceWorker } from "../instance/instance-worker.ts";
import { operatorTokenFileIn } from "../instance/operator-token.ts";
import { readSubdomain, workerUrlOf } from "../instance/worker-address.ts";
import { claimInstance } from "./claim-instance.ts";
import { connectTelegram } from "./connect-telegram.ts";
import { deployNewInstance } from "./deploy-new-instance.ts";
import { finishStoppedDeploy } from "./finish-deploy.ts";
import {
  connectToExistingWorker,
  waitUntilWorkerAnswers,
} from "./instance-connection.ts";
import { SetupFailed } from "./setup-failed.ts";
import type { SetupQuestions } from "./setup-questions.ts";
import {
  commandsOf,
  existingInstanceText,
  finishedText,
} from "./setup-texts.ts";

export interface InstanceSetup {
  readonly api: AccountApi;
  readonly instance: string;
  readonly folder: string;
  readonly questions: SetupQuestions;
}

const readWorkerUrlOf = (api: AccountApi, worker: string) =>
  readSubdomain(api).pipe(
    Effect.map(({ subdomain }) => workerUrlOf(worker, subdomain)),
    Effect.mapError(
      ({ message }) =>
        new SetupFailed({
          message: `Setup could not read the workers.dev address of the account. ${message}`,
        })
    )
  );

const deployOrConnect = Effect.fnUntraced(function* deployOrConnect({
  api,
  instance,
  folder,
  questions,
}: InstanceSetup) {
  const names = instanceNamesOf(instance);
  const { worker } = names;
  const readWorkerUrl = readWorkerUrlOf(api, worker);
  const advice = `Wait a minute, and then run ${commandsOf(instance).setup} again.`;
  const existing = yield* readInstanceWorker(api, names);
  if (Option.isSome(existing)) {
    yield* Console.log(existingInstanceText(instance));
    yield* finishStoppedDeploy(api, names, {
      databaseId: existing.value.databaseId,
      advice,
    });
    const workerUrl = yield* readWorkerUrl;
    const token = yield* connectToExistingWorker({
      api,
      worker,
      workerUrl,
      folder,
      advice,
    });
    return {
      running: { workerUrl, token: Redacted.value(token) },
      mayMoveBot: false,
    };
  }
  const { operatorToken, mayMoveBot } = yield* deployNewInstance({
    api,
    names,
    folder,
    questions,
    readWorkerUrl,
  });
  const running = {
    workerUrl: yield* readWorkerUrl,
    token: Redacted.value(operatorToken),
  };
  yield* Console.log("Waiting for the new address to answer...");
  yield* waitUntilWorkerAnswers(running, advice);
  return { running, mayMoveBot };
});

const withNextStep =
  (instance: string) =>
  ({ message }: { readonly message: string }) =>
    Effect.fail(
      new SetupFailed({
        message: `${message}\nThen run ${commandsOf(instance).setup} again. It goes on from here.`,
      })
    );

export const setupInstance = Effect.fnUntraced(
  function* setupInstance(setup: InstanceSetup) {
    const { instance, folder, questions } = setup;
    const startedAt = yield* Clock.currentTimeMillis;
    const commands = commandsOf(instance);
    const { running, mayMoveBot } = yield* deployOrConnect(setup);
    yield* Console.log("Connecting Telegram...");
    const botUsername = yield* connectTelegram({
      instance: running,
      mayMoveBot,
      confirmBotMove: questions.confirmBotMove,
      setupCommand: commands.setup,
      deleteCommand: commands.delete,
    });
    const isAlive = yield* claimInstance(running, commands.setup);
    yield* Console.log(
      finishedText({
        instance,
        isAlive,
        botUsername,
        workerUrl: running.workerUrl,
        tokenFile: operatorTokenFileIn(folder),
        tookMilliseconds: (yield* Clock.currentTimeMillis) - startedAt,
      })
    );
  },
  (effect, { instance }) =>
    effect.pipe(
      Effect.catchTags({
        CloudflareNotReached: withNextStep(instance),
        CloudflareRefused: withNextStep(instance),
      })
    )
);
