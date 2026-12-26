import { Clock, Console, Effect, Option, Redacted } from "effect";

import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import {
  instanceNamesOf,
  nameFromBeforeSetup,
} from "../instance/instance-names.ts";
import { readInstanceWorker } from "../instance/instance-worker.ts";
import type { InstanceWorker } from "../instance/instance-worker.ts";
import { operatorTokenFileIn } from "../instance/operator-token.ts";
import { readSubdomain, workerUrlOf } from "../instance/worker-address.ts";
import { claimInstance } from "./claim-instance.ts";
import type { ClaimResult } from "./claim-instance.ts";
import { connectTelegram } from "./connect-telegram.ts";
import { deployNewInstance } from "./deploy-new-instance.ts";
import {
  connectToExistingWorker,
  waitUntilCommitRuns,
  waitUntilWorkerAnswers,
} from "./instance-connection.ts";
import { cloudflareFailuresWithNextStep } from "./next-step.ts";
import { prepareChrome } from "./prepare-chrome.ts";
import { deployedCommitOf } from "./release.ts";
import type { Release } from "./release.ts";
import { SetupFailed } from "./setup-failed.ts";
import type { SetupQuestions } from "./setup-questions.ts";
import {
  commandsOf,
  existingInstanceText,
  finishedText,
  nameFromBeforeSetupText,
  newVersionSilentText,
  silentVersionText,
} from "./setup-texts.ts";
import type { SetupResult } from "./setup-texts.ts";
import { updateInstance } from "./update-instance.ts";

export interface InstanceSetup {
  readonly api: AccountApi;
  readonly instance: string;
  readonly folder: string;
  readonly questions: SetupQuestions;
  readonly release: Release;
  readonly changesModel: boolean;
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

const adviceToWait = (instance: string) =>
  `Wait a minute, and then run ${commandsOf(instance).setup} again.`;

const updateAndConnect = Effect.fnUntraced(function* updateAndConnect(
  { api, instance, folder, questions, release, changesModel }: InstanceSetup,
  worker: InstanceWorker
) {
  yield* Console.log(existingInstanceText(instance));
  const workerUrl = yield* readWorkerUrlOf(api, worker.name);
  const names = instanceNamesOf(instance);
  const update = yield* updateInstance({
    api,
    names,
    worker,
    workerUrl,
    release,
    questions,
    changesModel,
  });
  const adviceWhenSilent =
    update.change === "updated"
      ? newVersionSilentText(names, update.earlierVersionId)
      : silentVersionText(names);
  const token = yield* connectToExistingWorker({
    api,
    worker: worker.name,
    workerUrl,
    folder,
    advice: adviceWhenSilent,
  });
  const running = { workerUrl, token: Redacted.value(token) };
  const commit = deployedCommitOf(release);
  if (update.change === "updated" && commit !== "") {
    yield* waitUntilCommitRuns(running, commit, adviceWhenSilent);
  }
  return { running, mayMoveBot: false, change: update.change };
});

const deployFirst = Effect.fnUntraced(function* deployFirst({
  api,
  instance,
  folder,
  questions,
  release,
}: InstanceSetup) {
  const names = instanceNamesOf(instance);
  const readWorkerUrl = readWorkerUrlOf(api, names.worker);
  const { operatorToken, mayMoveBot } = yield* deployNewInstance({
    api,
    names,
    folder,
    questions,
    release,
    readWorkerUrl,
  });
  const running = {
    workerUrl: yield* readWorkerUrl,
    token: Redacted.value(operatorToken),
  };
  yield* Console.log("Waiting for the new address to answer...");
  yield* waitUntilWorkerAnswers(running, adviceToWait(instance));
  return { running, mayMoveBot, change: "new" as const };
});

const deployOrUpdate = Effect.fnUntraced(function* deployOrUpdate(
  setup: InstanceSetup
) {
  const existing = yield* readInstanceWorker(
    setup.api,
    instanceNamesOf(setup.instance)
  );
  return Option.isSome(existing)
    ? yield* updateAndConnect(setup, existing.value)
    : yield* deployFirst(setup);
});

const resultOf = (
  change: "new" | "up-to-date" | "updated",
  claim: ClaimResult
): SetupResult => {
  if (
    claim === "claimed-now" ||
    (change === "new" && claim !== "owned-without-claim")
  ) {
    return "alive";
  }
  return change === "new" ? "owned" : change;
};

export const setupInstance = Effect.fnUntraced(
  function* setupInstance(setup: InstanceSetup) {
    const { instance, folder, questions } = setup;
    if (instance === nameFromBeforeSetup) {
      return yield* new SetupFailed({
        message: nameFromBeforeSetupText(instance),
      });
    }
    const startedAt = yield* Clock.currentTimeMillis;
    const commands = commandsOf(instance);
    const { running, mayMoveBot, change } = yield* deployOrUpdate(setup);
    yield* Console.log("Connecting Telegram...");
    const botUsername = yield* connectTelegram({
      instance: running,
      mayMoveBot,
      confirmBotMove: questions.confirmBotMove,
      setupCommand: commands.setup,
      deleteCommand: commands.delete,
      worker: instanceNamesOf(instance).worker,
    });
    const claim = yield* claimInstance(running, commands.setup);
    yield* Console.log(
      finishedText({
        instance,
        result: resultOf(change, claim),
        botUsername,
        workerUrl: running.workerUrl,
        tokenFile: operatorTokenFileIn(folder),
        tookMilliseconds: (yield* Clock.currentTimeMillis) - startedAt,
      })
    );
    yield* prepareChrome(running, commands.setup);
  },
  (effect, { instance }) =>
    effect.pipe(Effect.catchTags(cloudflareFailuresWithNextStep(instance)))
);
