import { Console, Effect, Option } from "effect";

import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import { hasContainerApplication } from "../instance/container-application.ts";
import type { InstanceNames } from "../instance/instance-names.ts";
import {
  newOperatorToken,
  saveOperatorTokenFile,
} from "../instance/operator-token.ts";
import {
  askForBot,
  askForModel,
  waitUntilAccountIsReady,
} from "./ask-for-values.ts";
import {
  adviseOnFailure,
  applyDirectoryMigrations,
  deployWorker,
} from "./deploy-instance.ts";
import { instanceConfigOf } from "./instance-config.ts";
import { newInstanceSecrets } from "./instance-secrets.ts";
import {
  directoryHasOwners,
  findDatabase,
  makeBucketWhenMissing,
  makeDatabaseWhenMissing,
} from "./instance-stores.ts";
import { firstVarsOf, withReleaseVars } from "./instance-vars.ts";
import { shippedVar } from "./release.ts";
import type { Release } from "./release.ts";
import { SetupFailed } from "./setup-failed.ts";
import type { SetupQuestions } from "./setup-questions.ts";
import {
  commandsOf,
  halfDeletedText,
  oldContainerText,
} from "./setup-texts.ts";

const stopWhenHalfDeleted = Effect.fnUntraced(function* stopWhenHalfDeleted(
  api: AccountApi,
  names: InstanceNames
) {
  const database = yield* findDatabase(api, names);
  if (
    Option.isSome(database) &&
    (yield* directoryHasOwners(api, database.value.uuid))
  ) {
    return yield* new SetupFailed({ message: halfDeletedText(names.instance) });
  }
  if (yield* hasContainerApplication(api, names)) {
    return yield* new SetupFailed({
      message: oldContainerText(names.instance),
    });
  }
});

export interface NewInstance {
  readonly api: AccountApi;
  readonly names: InstanceNames;
  readonly folder: string;
  readonly questions: SetupQuestions;
  readonly release: Release;
  readonly readWorkerUrl: Effect.Effect<string, SetupFailed>;
}

export const deployNewInstance = Effect.fnUntraced(function* deployNewInstance({
  api,
  names,
  folder,
  questions,
  release,
  readWorkerUrl,
}: NewInstance) {
  const { shipped } = release;
  const accountId = api.account.id;
  const withAdvice = adviseOnFailure(
    Effect.succeed(`Run ${commandsOf(names.instance).setup} again.`)
  );

  yield* stopWhenHalfDeleted(api, names);
  yield* waitUntilAccountIsReady(api, questions);
  const workerUrl = yield* readWorkerUrl;
  const bot = yield* askForBot(
    shippedVar(shipped, "TELEGRAM_API_URL"),
    questions
  );
  const model = yield* askForModel(
    {
      accountId,
      anthropicApiUrl: shippedVar(shipped, "ANTHROPIC_API_URL"),
    },
    questions
  );

  yield* Console.log("\nMaking the database and the file storage...");
  yield* makeBucketWhenMissing(api, names);
  const databaseId = yield* makeDatabaseWhenMissing(api, names);
  const config = instanceConfigOf({
    shipped,
    names,
    accountId,
    databaseId,
    vars: withReleaseVars(
      firstVarsOf({ release, modelPath: model.path, accountId, workerUrl }),
      release
    ),
  });
  yield* applyDirectoryMigrations(config).pipe(withAdvice);

  yield* Console.log("Deploying Billy...");
  const operatorToken = yield* newOperatorToken;
  yield* saveOperatorTokenFile(folder, operatorToken);
  const secrets = yield* newInstanceSecrets({
    botToken: bot.token,
    operatorToken,
    model,
  });
  yield* deployWorker({ config, secrets }).pipe(withAdvice);
  return { operatorToken, mayMoveBot: bot.mayMove };
});
